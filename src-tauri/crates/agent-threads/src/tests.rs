use super::*;
use std::io::Write;

fn codex_lines(lines: &[&str]) -> Vec<u8> {
    lines.join("\n").into_bytes()
}

const META: &str = r#"{"timestamp":"2026-11-19T16:00:00.000Z","type":"session_meta","payload":{"id":"thread-1","cwd":"/Users/someone/work/garden-app","originator":"Codex Desktop","source":"vscode"}}"#;

fn started(turn: &str, trigger: &str, ts: &str) -> String {
    format!(r#"{{"timestamp":"{ts}","type":"event_msg","payload":{{"type":"task_started","turn_id":"{turn}","turn_attribution":{{"turn_trigger":"{trigger}"}}}}}}"#)
}

fn user(turn: &str, text: &str, ts: &str) -> String {
    format!(r#"{{"timestamp":"{ts}","type":"event_msg","payload":{{"type":"item_completed","turn_id":"{turn}","item":{{"type":"UserMessage","content":[{{"type":"text","text":"{text}"}}]}}}}}}"#)
}

fn done(turn: &str, answer: &str, ts: &str) -> String {
    format!(r#"{{"timestamp":"{ts}","type":"event_msg","payload":{{"type":"task_complete","turn_id":"{turn}","last_agent_message":"{answer}"}}}}"#)
}

#[test]
fn reads_the_persons_turns_with_their_answers() {
    let lines = [
        META.to_string(),
        started("a", "composer", "2026-11-19T16:01:00.000Z"),
        user("a", "Fix the watering schedule", "2026-11-19T16:01:01.000Z"),
        r#"{"timestamp":"2026-11-19T16:01:05.000Z","type":"response_item","payload":{"type":"function_call_output","output":"secret tool output"}}"#.to_string(),
        done("a", "Fixed it. Next is the reminder copy.", "2026-11-19T16:03:00.000Z"),
    ];
    let thread = parse_codex(&codex_lines(&lines.iter().map(String::as_str).collect::<Vec<_>>()), "local").expect("thread");
    assert_eq!(thread.id, "thread-1");
    assert_eq!(thread.folder, "garden-app");
    assert_eq!(thread.turns.len(), 1);
    assert_eq!(thread.turns[0].user, "Fix the watering schedule");
    assert_eq!(thread.turns[0].agent, "Fixed it. Next is the reminder copy.");
    assert!(!format!("{thread:?}").contains("secret tool output"));
}

#[test]
fn leaves_out_script_runs_subagents_and_automations() {
    let exec = META.replace("Codex Desktop", "codex_exec").replace("\"vscode\"", "\"exec\"");
    let subagent = META.replace("\"vscode\"", r#"{"subagent":{"thread_spawn":{"parent_thread_id":"p"}}}"#);
    for meta in [exec, subagent] {
        let lines = [meta, started("a", "composer", "2026-11-19T16:01:00Z"), user("a", "hi", "2026-11-19T16:01:01Z"), done("a", "ok", "2026-11-19T16:02:00Z")];
        assert!(parse_codex(lines.join("\n").as_bytes(), "local").is_none());
    }
    let automation = [META.to_string(), started("a", "automation", "2026-11-19T16:01:00Z"), user("a", "heartbeat", "2026-11-19T16:01:01Z"), done("a", "ok", "2026-11-19T16:02:00Z")];
    assert!(parse_codex(automation.join("\n").as_bytes(), "local").is_none());
}

#[test]
fn keeps_threads_typed_in_a_terminal() {
    let lines = [META.to_string(), started("a", "user", "2026-11-19T16:01:00Z"), user("a", "Outline the interview notes", "2026-11-19T16:01:01Z"), done("a", "Five lines.", "2026-11-19T16:02:00Z")];
    let thread = parse_codex(lines.join("\n").as_bytes(), "local").expect("thread");
    assert_eq!(thread.turns[0].user, "Outline the interview notes");
}

#[test]
fn skips_injected_context_and_keeps_an_unanswered_last_message() {
    let lines = [
        META.to_string(),
        started("a", "composer", "2026-11-19T16:01:00Z"),
        user("a", "<environment_context> cwd", "2026-11-19T16:01:00Z"),
        user("a", "Draft the release note", "2026-11-19T16:01:01Z"),
    ];
    let thread = parse_codex(lines.join("\n").as_bytes(), "local").expect("thread");
    assert_eq!(thread.turns.len(), 1);
    assert_eq!(thread.turns[0].user, "Draft the release note");
    assert_eq!(thread.turns[0].agent, "");
}

#[test]
fn masks_secrets_and_keeps_both_ends_of_long_answers() {
    assert_eq!(tidy("key sk-abcdefghijklmnopqrstuv here"), "key [redacted] here");
    let answer = format!("{}{}", "a".repeat(400), "b".repeat(700));
    let kept = clip_ends(&answer, AGENT_HEAD_CHARS, AGENT_TAIL_CHARS);
    assert!(kept.starts_with(&"a".repeat(AGENT_HEAD_CHARS)));
    assert!(kept.ends_with(&"b".repeat(AGENT_TAIL_CHARS)));
    assert!(kept.contains(" … "));
    assert_eq!(clip("한국어 문장입니다", 4), "한국어…");
}

#[test]
fn merges_a_thread_split_across_files() {
    let first = vec![
        Turn { ts: "2026-11-19T16:01:00Z".into(), user: "Pick the D variant?".into(), agent: String::new() },
        Turn { ts: "2026-11-19T15:00:00Z".into(), user: "Start".into(), agent: "Started".into() },
    ];
    let second = vec![Turn { ts: "2026-11-19T16:01:20Z".into(), user: "Pick the D variant?".into(), agent: "Yes, only the colors changed.".into() }];
    let merged = merge_turns(first, second);
    assert_eq!(merged.len(), 2);
    assert_eq!(merged[1].agent, "Yes, only the colors changed.");
}

#[test]
fn reads_epoch_seconds_with_offsets() {
    assert_eq!(epoch_seconds("1970-01-01T00:00:00Z"), Some(0));
    assert_eq!(epoch_seconds("2026-11-19T16:01:00.123Z"), Some(1_795_104_060));
    assert_eq!(epoch_seconds("2026-11-20T01:01:00+09:00"), Some(1_795_104_060));
}

#[test]
fn keeps_the_first_message_and_the_newest_turns_in_the_window() {
    let turns = (0..12)
        .map(|day| Turn { ts: format!("2026-11-{:02}T10:00:00Z", day + 1), user: format!("m{day}"), agent: String::new() })
        .collect();
    let thread = Thread { app: "codex".into(), id: "t".into(), title: String::new(), folder: String::new(), host: "local".into(), turns };
    let since = epoch_seconds("2026-11-02T00:00:00Z").unwrap();
    let kept = window(thread.clone(), since, None).expect("in window");
    assert_eq!(kept.turns.len(), MAX_WINDOW_TURNS + 1);
    assert_eq!(kept.turns[0].user, "m0");
    assert_eq!(kept.turns.last().unwrap().user, "m11");
    assert!(window(thread, epoch_seconds("2026-12-01T00:00:00Z").unwrap(), None).is_none());
}

#[test]
fn an_end_time_reads_the_thread_as_it_was_that_morning() {
    let turns = (0..12)
        .map(|day| Turn { ts: format!("2026-11-{:02}T10:00:00Z", day + 1), user: format!("m{day}"), agent: String::new() })
        .collect();
    let thread = Thread { app: "codex".into(), id: "t".into(), title: String::new(), folder: String::new(), host: "local".into(), turns };
    let since = epoch_seconds("2026-11-02T00:00:00Z").unwrap();
    let until = epoch_seconds("2026-11-06T00:00:00Z").unwrap();
    let kept = window(thread.clone(), since, Some(until)).expect("in window");
    let users: Vec<&str> = kept.turns.iter().map(|turn| turn.user.as_str()).collect();
    assert_eq!(users, ["m0", "m1", "m2", "m3", "m4"]);
    // A thread that only started after that morning was not there yet.
    assert!(window(thread, epoch_seconds("2026-10-25T00:00:00Z").unwrap(), Some(epoch_seconds("2026-10-30T00:00:00Z").unwrap())).is_none());
}

#[test]
fn reads_claude_sessions_without_tool_results() {
    let lines = [
        r#"{"type":"user","sessionId":"s1","cwd":"/tmp/notes","timestamp":"2026-11-19T10:00:00Z","message":{"role":"user","content":"Summarize the meeting"}}"#,
        r#"{"type":"assistant","timestamp":"2026-11-19T10:00:05Z","message":{"content":[{"type":"text","text":"Here is the summary"}]}}"#,
        r#"{"type":"user","timestamp":"2026-11-19T10:00:06Z","message":{"role":"user","content":[{"type":"tool_result","content":"file text"}]}}"#,
        r#"{"type":"user","isSidechain":true,"timestamp":"2026-11-19T10:00:07Z","message":{"role":"user","content":"side"}}"#,
    ];
    let thread = parse_claude(lines.join("\n").as_bytes(), "local").expect("thread");
    assert_eq!(thread.app, "claude");
    assert_eq!(thread.folder, "notes");
    assert_eq!(thread.turns.len(), 1);
    assert_eq!(thread.turns[0].agent, "Here is the summary");
}

#[test]
fn leaves_out_claude_script_runs() {
    let run = |entrypoint: &str| {
        let line = r#"{"type":"user","sessionId":"s1","cwd":"/tmp/notes","entrypoint":"FROM","timestamp":"2026-11-19T10:00:00Z","message":{"role":"user","content":"Summarize the meeting"}}"#;
        parse_claude(line.replace("FROM", entrypoint).as_bytes(), "local")
    };
    assert!(run("sdk-cli").is_none());
    assert!(run("sdk-ts").is_none());
    assert!(run("cli").is_some());
    assert!(run("claude-vscode").is_some());
}

#[test]
fn collects_recent_local_files_including_compressed_and_split_ones() {
    let home = tempfile::tempdir().unwrap();
    let day = home.path().join(".codex/sessions/2026/11/19");
    fs::create_dir_all(&day).unwrap();
    let first = [META.to_string(), started("a", "composer", "2026-11-19T16:01:00Z"), user("a", "Plan the launch", "2026-11-19T16:01:01Z"), done("a", "Planned. Left: pricing copy.", "2026-11-19T16:02:00Z")].join("\n");
    let second = [META.to_string(), started("b", "composer", "2026-11-19T17:01:00Z"), user("b", "Write the pricing copy", "2026-11-19T17:01:01Z"), done("b", "Drafted.", "2026-11-19T17:02:00Z")].join("\n");
    fs::write(day.join("rollout-2026-11-19T16-00-00-thread-1.jsonl"), first).unwrap();
    // A compressed rollout: ruzstd's encoder writes the frame the decoder reads back.
    let compressed = ruzstd::encoding::compress_to_vec(second.as_bytes(), ruzstd::encoding::CompressionLevel::Fastest);
    let mut file = fs::File::create(day.join("rollout-2026-11-19T17-00-00-thread-1_seg.jsonl.zst")).unwrap();
    file.write_all(&compressed).unwrap();
    fs::write(home.path().join(".codex/session_index.jsonl"), r#"{"id":"thread-1","thread_name":"Launch plan"}"#).unwrap();
    let since = SystemTime::now() - std::time::Duration::from_secs(3600);
    let threads = collect_local(home.path(), since, epoch_seconds("2026-11-18T00:00:00Z").unwrap(), None);
    assert_eq!(threads.len(), 1);
    assert_eq!(threads[0].title, "Launch plan");
    assert_eq!(threads[0].turns.len(), 2);
    assert_eq!(threads[0].turns[1].user, "Write the pricing copy");
}



/// Manual check against this computer's own threads; prints counts and titles only.
/// cargo test -p drifty-agent-threads -- --ignored --nocapture
#[test]
#[ignore]
fn reads_this_computers_recent_threads() {
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from).expect("HOME");
    let since = SystemTime::now() - std::time::Duration::from_secs(3 * 86_400);
    let since_epoch = since.duration_since(SystemTime::UNIX_EPOCH).unwrap().as_secs() as i64;
    let started = std::time::Instant::now();
    let threads = collect_local(&home, since, since_epoch, None);
    let turns: usize = threads.iter().map(|thread| thread.turns.len()).sum();
    let answered: usize = threads.iter().flat_map(|thread| &thread.turns).filter(|turn| !turn.agent.is_empty()).count();
    println!("threads {} turns {} answered {} in {:?}", threads.len(), turns, answered, started.elapsed());
    for thread in threads.iter().take(8) {
        println!("  {} {} [{}] {} turns", thread.app, thread.title, thread.folder, thread.turns.len());
    }
    let bytes = serde_json::to_vec(&threads).unwrap().len();
    println!("json bytes {bytes}");
}

