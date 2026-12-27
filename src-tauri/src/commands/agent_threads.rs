//! The person's recent Codex and Claude Code threads for the morning brief.
//!
//! Threads on this computer are read by the drifty-agent-threads crate. Threads on a
//! computer the person added under Agents as an SSH source are read there by a small
//! stdlib-only script sent over stdin; it applies the same rules and returns only the
//! cut-short turns, so whole transcripts never leave that computer. Nothing here is
//! sent anywhere else: the page passes the result to the person's own CLI.

use drifty_agent_threads::{add_thread, collect_local, finish, Thread};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const EXPORTER: &str = include_str!("agent_threads_exporter.py");
const SSH_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_SSH_RESPONSE_BYTES: usize = 8 * 1024 * 1024;
const MAX_SSH_HOSTS: usize = 5;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentThreadsRequest {
    /// Start of the window, in milliseconds since 1970.
    pub since_ms: i64,
    /// End of the window, for a past morning's brief; absent reads up to now.
    #[serde(default)]
    pub until_ms: Option<i64>,
    /// SSH hosts the person added under Agents.
    #[serde(default)]
    pub ssh_hosts: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentThreadSource {
    pub host: String,
    pub ok: bool,
    pub threads: usize,
    pub message: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentThreadsResult {
    pub threads: Vec<Thread>,
    pub sources: Vec<AgentThreadSource>,
}

fn host_pattern() -> &'static regex::Regex {
    static PATTERN: OnceLock<regex::Regex> = OnceLock::new();
    PATTERN.get_or_init(|| {
        regex::Regex::new(r"\A(?:[A-Za-z0-9][A-Za-z0-9._-]{0,127}@)?[A-Za-z0-9][A-Za-z0-9._-]{0,254}\z").expect("host pattern")
    })
}

/// The same host rule the Agents SSH sources use; an option-looking value never reaches ssh.
pub(crate) fn valid_ssh_host(host: &str) -> bool {
    host_pattern().is_match(host)
}

fn ssh_program() -> &'static str {
    if cfg!(windows) {
        "ssh"
    } else {
        "/usr/bin/ssh"
    }
}

fn read_remote(host: &str, since_epoch: i64, until_epoch: Option<i64>) -> Result<Vec<Thread>, String> {
    if !valid_ssh_host(host) {
        return Err("That SSH host name is not valid.".into());
    }
    let mut child = Command::new(ssh_program())
        .args(["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "-o", "ConnectionAttempts=1", "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2"])
        .arg(host)
        .arg(match until_epoch {
            Some(until) => format!("python3 - {since_epoch} {until}"),
            None => format!("python3 - {since_epoch}"),
        })
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "SSH is not available on this computer.".to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(EXPORTER.as_bytes());
    }
    let mut stdout = child.stdout.take().ok_or("SSH output is unavailable.")?;
    let reader = std::thread::spawn(move || {
        let mut buffer = Vec::new();
        let _ = stdout.by_ref().take(MAX_SSH_RESPONSE_BYTES as u64 + 1).read_to_end(&mut buffer);
        buffer
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() > SSH_TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The SSH computer took too long to answer.".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(_) => return Err("SSH stopped unexpectedly.".into()),
        }
    };
    let output = reader.join().unwrap_or_default();
    if !status.success() {
        return Err(match status.code() {
            Some(255) => "Could not connect over SSH.".into(),
            _ => "The SSH computer could not read its threads (python3 is needed there).".into(),
        });
    }
    if output.len() > MAX_SSH_RESPONSE_BYTES {
        return Err("The SSH computer returned too much.".into());
    }
    let mut threads: Vec<Thread> = serde_json::from_slice(&output).map_err(|_| "The SSH computer returned an unreadable answer.".to_string())?;
    for thread in &mut threads {
        thread.host = host.to_owned();
    }
    Ok(threads)
}

fn collect(home: std::path::PathBuf, request: AgentThreadsRequest) -> AgentThreadsResult {
    let since_epoch = request.since_ms.div_euclid(1000);
    let until_epoch = request.until_ms.map(|until| until.div_euclid(1000));
    let since = UNIX_EPOCH + Duration::from_secs(since_epoch.max(0) as u64);
    let local = collect_local(&home, since.min(SystemTime::now()), since_epoch, until_epoch);
    let mut sources = vec![AgentThreadSource { host: "local".into(), ok: true, threads: local.len(), message: None }];
    let mut all = local;
    let mut hosts: Vec<String> = Vec::new();
    for host in request.ssh_hosts {
        if !hosts.contains(&host) && hosts.len() < MAX_SSH_HOSTS {
            hosts.push(host);
        }
    }
    for host in hosts {
        match read_remote(&host, since_epoch, until_epoch) {
            Ok(threads) => {
                sources.push(AgentThreadSource { host: host.clone(), ok: true, threads: threads.len(), message: None });
                for thread in threads {
                    add_thread(&mut all, thread);
                }
            }
            Err(message) => sources.push(AgentThreadSource { host, ok: false, threads: 0, message: Some(message) }),
        }
    }
    // Titles were already applied on each computer; this keeps them and re-sorts after merging.
    let threads = finish(all, &HashMap::new(), since_epoch, until_epoch);
    AgentThreadsResult { threads, sources }
}

/// Recent threads from this computer and the given SSH hosts, newest first.
#[tauri::command]
pub async fn agent_threads_recent(app: AppHandle, request: AgentThreadsRequest) -> Result<AgentThreadsResult, String> {
    let home = app.path().home_dir().map_err(|_| "Your home folder could not be found.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || collect(home, request))
        .await
        .map_err(|_| "Reading agent threads stopped unexpectedly.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_option_looking_hosts() {
        assert!(valid_ssh_host("studio-mini"));
        assert!(valid_ssh_host("me@build.example.com"));
        assert!(!valid_ssh_host("-oProxyCommand=evil"));
        assert!(!valid_ssh_host("host name"));
        assert!(!valid_ssh_host(""));
    }
}

