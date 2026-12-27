//! The person's own recent agent threads, cut short.
//!
//! Codex keeps one rollout per thread under ~/.codex/sessions (and
//! ~/.codex/archived_sessions once archived), sometimes zstd-compressed and
//! sometimes split across several files after compaction or a resume. Claude
//! Code keeps one JSONL file per session under ~/.claude/projects.
//!
//! Only what the morning brief needs is kept: each turn's time, the person's
//! message and both ends of the agent's final answer, each cut short with
//! obvious secrets masked. Tool calls, tool output, reasoning and attachments
//! are never read into the result. Script runs (codex exec, claude -p), subagents and
//! turns no person typed are left out. Neither format is a published
//! interface, so every reader fails soft: an unreadable line or file is skipped.

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::SystemTime;

pub const USER_CHARS: usize = 600;
pub const AGENT_HEAD_CHARS: usize = 250;
pub const AGENT_TAIL_CHARS: usize = 550;
/// Turns kept per thread inside the window (the newest), besides its first message.
pub const MAX_WINDOW_TURNS: usize = 8;
/// Files larger than this are skipped rather than read whole.
pub const MAX_FILE_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    /// RFC 3339 time the person's message was sent.
    pub ts: String,
    pub user: String,
    pub agent: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    /// "codex" or "claude".
    pub app: String,
    pub id: String,
    pub title: String,
    /// The folder name the thread worked in (its last path component only).
    pub folder: String,
    /// "local" or the SSH host the thread was read from.
    pub host: String,
    pub turns: Vec<Turn>,
}

fn secret_pattern() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| {
        Regex::new(r"(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|sbp_[A-Za-z0-9_]{16,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)")
            .expect("secret pattern")
    })
}

/// Collapses whitespace and masks strings shaped like API keys and tokens.
pub fn tidy(text: &str) -> String {
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    secret_pattern().replace_all(&collapsed, "[redacted]").into_owned()
}

/// At most `limit` characters, ending in an ellipsis when cut.
pub fn clip(text: &str, limit: usize) -> String {
    let tidy = tidy(text);
    if tidy.chars().count() <= limit {
        return tidy;
    }
    let mut out: String = tidy.chars().take(limit.saturating_sub(1)).collect();
    out.push('…');
    out
}

/// Both ends of an answer: what the agent did first, and what it says is left at the end.
pub fn clip_ends(text: &str, head: usize, tail: usize) -> String {
    let tidy = tidy(text);
    let count = tidy.chars().count();
    if count <= head + tail + 3 {
        return tidy;
    }
    let start: String = tidy.chars().take(head).collect();
    let end: String = tidy.chars().skip(count - tail).collect();
    format!("{start} … {end}")
}

fn text_of(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(items) => items
            .iter()
            .filter_map(|item| {
                let kind = item.get("type").and_then(Value::as_str).unwrap_or("");
                if matches!(kind, "text" | "input_text" | "output_text" | "Text") {
                    item.get("text").and_then(Value::as_str).map(str::to_owned)
                } else {
                    None
                }
            })
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

const INJECTED: [&str; 5] = [
    "<environment_context>",
    "# AGENTS.md instructions",
    "<turn_aborted>",
    "<user_instructions>",
    "<permissions instructions>",
];

fn injected(text: &str) -> bool {
    let start = text.trim_start();
    INJECTED.iter().any(|prefix| start.starts_with(prefix))
}

fn folder_name(cwd: &str) -> String {
    Path::new(cwd)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[derive(Default)]
struct PendingTurn {
    ts: String,
    user: String,
    trigger: Option<String>,
}

/// One Codex rollout file, or None for script runs, subagents, automations and empty files.
pub fn parse_codex(data: &[u8], host: &str) -> Option<Thread> {
    let text = String::from_utf8_lossy(data);
    let mut meta: Option<Value> = None;
    let mut pending: HashMap<String, PendingTurn> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    let mut turns: Vec<(Turn, Option<String>)> = Vec::new();
    let mut current_turn = String::new();
    for line in text.lines() {
        let relevant = ["\"session_meta\"", "\"UserMessage\"", "\"task_complete\"", "\"task_started\"", "\"user_message\""]
            .iter()
            .any(|key| line.contains(key));
        if !relevant {
            continue;
        }
        let Ok(record) = serde_json::from_str::<Value>(line) else { continue };
        let payload = record.get("payload").cloned().unwrap_or(Value::Null);
        let ts = record.get("timestamp").and_then(Value::as_str).unwrap_or("").to_owned();
        if record.get("type").and_then(Value::as_str) == Some("session_meta") {
            if meta.is_none() {
                meta = Some(payload);
            }
            continue;
        }
        let kind = payload.get("type").and_then(Value::as_str).unwrap_or("");
        let turn_id = payload.get("turn_id").and_then(Value::as_str).map(str::to_owned);
        match kind {
            "task_started" => {
                let id = turn_id.unwrap_or_default();
                current_turn = id.clone();
                let trigger = payload
                    .pointer("/turn_attribution/turn_trigger")
                    .and_then(Value::as_str)
                    .map(str::to_owned);
                let entry = pending.entry(id.clone()).or_default();
                entry.trigger = trigger;
                if !order.contains(&id) {
                    order.push(id);
                }
            }
            "item_completed" | "user_message" => {
                let message = if kind == "item_completed" {
                    let item = payload.get("item").cloned().unwrap_or(Value::Null);
                    if item.get("type").and_then(Value::as_str) != Some("UserMessage") {
                        continue;
                    }
                    text_of(item.get("content").unwrap_or(&Value::Null))
                } else {
                    payload.get("message").and_then(Value::as_str).unwrap_or("").to_owned()
                };
                if message.trim().is_empty() || injected(&message) {
                    continue;
                }
                let id = turn_id.unwrap_or_else(|| current_turn.clone());
                let entry = pending.entry(id.clone()).or_default();
                if entry.user.is_empty() {
                    entry.user = message;
                    entry.ts = ts;
                }
                if !order.contains(&id) {
                    order.push(id);
                }
            }
            "task_complete" => {
                let id = turn_id.unwrap_or_else(|| current_turn.clone());
                let entry = pending.remove(&id).unwrap_or_default();
                order.retain(|other| other != &id);
                let answer = payload.get("last_agent_message").and_then(Value::as_str).unwrap_or("");
                if entry.user.is_empty() && answer.is_empty() {
                    continue;
                }
                let at = if entry.ts.is_empty() { ts } else { entry.ts };
                turns.push((
                    Turn { ts: at, user: clip(&entry.user, USER_CHARS), agent: clip_ends(answer, AGENT_HEAD_CHARS, AGENT_TAIL_CHARS) },
                    entry.trigger,
                ));
            }
            _ => {}
        }
    }
    // A turn still running, or cut off, keeps the person's message without an answer.
    for id in order {
        if let Some(entry) = pending.remove(&id) {
            if !entry.user.is_empty() {
                turns.push((Turn { ts: entry.ts, user: clip(&entry.user, USER_CHARS), agent: String::new() }, entry.trigger));
            }
        }
    }
    let meta = meta?;
    let originator = meta.get("originator").and_then(Value::as_str).unwrap_or("");
    let source = meta.get("source").cloned().unwrap_or(Value::Null);
    if originator == "codex_exec" || source.as_str() == Some("exec") || source.get("subagent").is_some() {
        return None;
    }
    turns.retain(|(turn, _)| !turn.ts.is_empty());
    // The Codex app marks a typed message "composer"; Codex in a terminal marks it "user".
    let typed = turns
        .iter()
        .any(|(turn, trigger)| !turn.user.is_empty() && matches!(trigger.as_deref(), None | Some("composer" | "user")));
    if !typed {
        return None;
    }
    let mut turns: Vec<Turn> = turns.into_iter().map(|(turn, _)| turn).collect();
    turns.sort_by(|a, b| a.ts.cmp(&b.ts));
    let id = meta.get("id").and_then(Value::as_str)?.to_owned();
    Some(Thread {
        app: "codex".into(),
        id,
        title: String::new(),
        folder: folder_name(meta.get("cwd").and_then(Value::as_str).unwrap_or("")),
        host: host.into(),
        turns,
    })
}

/// One Claude Code session file.
pub fn parse_claude(data: &[u8], host: &str) -> Option<Thread> {
    let text = String::from_utf8_lossy(data);
    let mut turns: Vec<Turn> = Vec::new();
    let mut session = String::new();
    let mut folder = String::new();
    for line in text.lines() {
        let Ok(record) = serde_json::from_str::<Value>(line) else { continue };
        if session.is_empty() {
            session = record.get("sessionId").and_then(Value::as_str).unwrap_or("").to_owned();
        }
        if folder.is_empty() {
            folder = folder_name(record.get("cwd").and_then(Value::as_str).unwrap_or(""));
        }
        if record.get("isSidechain").and_then(Value::as_bool) == Some(true)
            || record.get("isMeta").and_then(Value::as_bool) == Some(true)
            // claude -p and Agent SDK runs ("sdk-cli", "sdk-ts", …) are scripts, like codex exec.
            || record.get("entrypoint").and_then(Value::as_str).is_some_and(|from| from.starts_with("sdk"))
        {
            continue;
        }
        let message = record.get("message").cloned().unwrap_or(Value::Null);
        let ts = record.get("timestamp").and_then(Value::as_str).unwrap_or("").to_owned();
        match record.get("type").and_then(Value::as_str) {
            Some("user") if message.get("role").and_then(Value::as_str) == Some("user") => {
                let content = message.get("content").cloned().unwrap_or(Value::Null);
                let tool_result = content
                    .as_array()
                    .map(|items| items.iter().any(|item| item.get("type").and_then(Value::as_str) == Some("tool_result")))
                    .unwrap_or(false);
                if tool_result {
                    continue;
                }
                let words = text_of(&content);
                let start = words.trim_start();
                if words.trim().is_empty() || start.starts_with("<command-") || start.starts_with("<local-command") || start.starts_with("Caveat:") {
                    continue;
                }
                turns.push(Turn { ts, user: clip(&words, USER_CHARS), agent: String::new() });
            }
            Some("assistant") => {
                let words = text_of(message.get("content").unwrap_or(&Value::Null));
                if let (Some(last), false) = (turns.last_mut(), words.trim().is_empty()) {
                    last.agent = clip_ends(&words, AGENT_HEAD_CHARS, AGENT_TAIL_CHARS);
                }
            }
            _ => {}
        }
    }
    turns.retain(|turn| !turn.ts.is_empty());
    if turns.is_empty() || session.is_empty() {
        return None;
    }
    Some(Thread { app: "claude".into(), id: session, title: String::new(), folder, host: host.into(), turns })
}

/// Turns from two files of the same thread. A message sent just before the thread
/// moved to a new file appears twice: unanswered in the old file and answered in the
/// new one, a few seconds apart. The answered copy is kept.
pub fn merge_turns(a: Vec<Turn>, b: Vec<Turn>) -> Vec<Turn> {
    let mut by_key: HashMap<(String, String), Turn> = HashMap::new();
    for turn in a.into_iter().chain(b) {
        let key = (turn.ts.clone(), turn.user.chars().take(80).collect::<String>());
        match by_key.get(&key) {
            Some(existing) if !existing.agent.is_empty() || turn.agent.is_empty() => {}
            _ => {
                by_key.insert(key, turn);
            }
        }
    }
    let mut turns: Vec<Turn> = by_key.into_values().collect();
    turns.sort_by(|x, y| x.ts.cmp(&y.ts));
    let mut out = Vec::with_capacity(turns.len());
    for (index, turn) in turns.iter().enumerate() {
        if turn.agent.is_empty() && !turn.user.is_empty() {
            let prefix: String = turn.user.chars().take(80).collect();
            let answered_soon = turns[index + 1..turns.len().min(index + 6)].iter().any(|later| {
                !later.agent.is_empty()
                    && later.user.chars().take(80).collect::<String>() == prefix
                    && seconds_between(&turn.ts, &later.ts).is_some_and(|gap| (0..=600).contains(&gap))
            });
            if answered_soon {
                continue;
            }
        }
        out.push(turn.clone());
    }
    out
}

/// Seconds from one RFC 3339 UTC time ("2026-11-20T01:23:08.602Z") to another.
fn seconds_between(from: &str, to: &str) -> Option<i64> {
    Some(epoch_seconds(to)? - epoch_seconds(from)?)
}

/// Seconds since 1970 for an RFC 3339 time with a Z or numeric offset.
pub fn epoch_seconds(ts: &str) -> Option<i64> {
    let bytes = ts.as_bytes();
    if bytes.len() < 19 {
        return None;
    }
    let num = |range: std::ops::Range<usize>| ts.get(range)?.parse::<i64>().ok();
    let (year, month, day) = (num(0..4)?, num(5..7)?, num(8..10)?);
    let (hour, minute, second) = (num(11..13)?, num(14..16)?, num(17..19)?);
    let mut offset = 0;
    if let Some(sign_at) = ts[19..].find(['+', '-']).map(|at| at + 19) {
        let sign = if bytes[sign_at] == b'-' { -1 } else { 1 };
        let hours = ts.get(sign_at + 1..sign_at + 3)?.parse::<i64>().ok()?;
        let minutes = ts.get(sign_at + 4..sign_at + 6).and_then(|value| value.parse::<i64>().ok()).unwrap_or(0);
        offset = sign * (hours * 3600 + minutes * 60);
    }
    // Days from civil date (Howard Hinnant's algorithm).
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(days * 86_400 + hour * 3600 + minute * 60 + second - offset)
}

/// Keeps the thread's first message and its newest turns at or after `since` and, when
/// given, before `until` (a past morning reads as it was then), or None when none of its
/// turns fall in the window.
pub fn window(mut thread: Thread, since_epoch: i64, until_epoch: Option<i64>) -> Option<Thread> {
    let in_window: Vec<usize> = thread
        .turns
        .iter()
        .enumerate()
        .filter(|(_, turn)| epoch_seconds(&turn.ts).is_some_and(|at| at >= since_epoch && until_epoch.is_none_or(|until| at < until)))
        .map(|(index, _)| index)
        .collect();
    if in_window.is_empty() {
        return None;
    }
    let keep_from = in_window.len().saturating_sub(MAX_WINDOW_TURNS);
    let mut kept: Vec<usize> = in_window[keep_from..].to_vec();
    if kept.first() != Some(&0) {
        kept.insert(0, 0);
    }
    thread.turns = kept.into_iter().map(|index| thread.turns[index].clone()).collect();
    Some(thread)
}

/// Reads a whole file, unpacking .zst. None when it is too large or unreadable.
pub fn read_file(path: &Path) -> Option<Vec<u8>> {
    let size = fs::metadata(path).ok()?.len();
    if size > MAX_FILE_BYTES {
        return None;
    }
    let raw = fs::read(path).ok()?;
    if path.extension().and_then(|ext| ext.to_str()) == Some("zst") {
        let mut decoder = ruzstd::decoding::StreamingDecoder::new(raw.as_slice()).ok()?;
        let mut out = Vec::new();
        decoder.read_to_end(&mut out).ok()?;
        return Some(out);
    }
    Some(raw)
}

fn walk(root: &Path, since: SystemTime, keep: &dyn Fn(&Path) -> bool, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            walk(&path, since, keep, out);
        } else if kind.is_file() && keep(&path) {
            let fresh = entry.metadata().and_then(|meta| meta.modified()).is_ok_and(|modified| modified >= since);
            if fresh {
                out.push(path);
            }
        }
    }
}

fn codex_titles(home: &Path) -> HashMap<String, String> {
    let mut titles = HashMap::new();
    let Ok(text) = fs::read_to_string(home.join(".codex/session_index.jsonl")) else { return titles };
    for line in text.lines() {
        let Ok(record) = serde_json::from_str::<Value>(line) else { continue };
        if let (Some(id), Some(name)) = (record.get("id").and_then(Value::as_str), record.get("thread_name").and_then(Value::as_str)) {
            titles.insert(id.to_owned(), name.to_owned());
        }
    }
    titles
}

/// Adds a thread, merging it into an earlier file of the same thread.
pub fn add_thread(found: &mut Vec<Thread>, thread: Thread) {
    if let Some(existing) = found.iter_mut().find(|other| other.app == thread.app && other.id == thread.id) {
        let earlier = std::mem::take(&mut existing.turns);
        existing.turns = merge_turns(earlier, thread.turns);
        if existing.folder.is_empty() {
            existing.folder = thread.folder;
        }
    } else {
        found.push(thread);
    }
}

/// Every thread under this home folder whose files changed since `since`, cut to the
/// window from `since_epoch` to `until_epoch` (open when None), newest first.
pub fn collect_local(home: &Path, since: SystemTime, since_epoch: i64, until_epoch: Option<i64>) -> Vec<Thread> {
    let mut found: Vec<Thread> = Vec::new();
    let mut codex_files = Vec::new();
    let is_rollout = |path: &Path| path.file_name().and_then(|name| name.to_str()).is_some_and(|name| name.starts_with("rollout-") && (name.ends_with(".jsonl") || name.ends_with(".jsonl.zst")));
    walk(&home.join(".codex/sessions"), since, &is_rollout, &mut codex_files);
    walk(&home.join(".codex/archived_sessions"), since, &is_rollout, &mut codex_files);
    codex_files.sort();
    for path in codex_files {
        if let Some(thread) = read_file(&path).and_then(|data| parse_codex(&data, "local")) {
            add_thread(&mut found, thread);
        }
    }
    let mut claude_files = Vec::new();
    let is_session = |path: &Path| {
        path.extension().and_then(|ext| ext.to_str()) == Some("jsonl")
            && !path.components().any(|part| part.as_os_str() == "subagents")
    };
    walk(&home.join(".claude/projects"), since, &is_session, &mut claude_files);
    for path in claude_files {
        if let Some(thread) = read_file(&path).and_then(|data| parse_claude(&data, "local")) {
            add_thread(&mut found, thread);
        }
    }
    let titles = codex_titles(home);
    finish(found, &titles, since_epoch, until_epoch)
}

/// Titles, the time window and newest-first order for collected threads.
pub fn finish(found: Vec<Thread>, titles: &HashMap<String, String>, since_epoch: i64, until_epoch: Option<i64>) -> Vec<Thread> {
    let mut threads: Vec<Thread> = found
        .into_iter()
        .map(|mut thread| {
            let fallback = thread.turns.first().map(|turn| clip(&turn.user, 80)).unwrap_or_default();
            let named = titles.get(&thread.id).cloned().or_else(|| (!thread.title.is_empty()).then(|| thread.title.clone()));
            thread.title = clip(named.as_deref().unwrap_or(&fallback), 120);
            thread
        })
        .filter_map(|thread| window(thread, since_epoch, until_epoch))
        .collect();
    threads.sort_by(|a, b| {
        let last = |thread: &Thread| thread.turns.last().map(|turn| turn.ts.clone()).unwrap_or_default();
        last(b).cmp(&last(a))
    });
    threads
}

#[cfg(test)]
mod tests;

