//! Observe capture progress independently of the renderer and SQLite.
//! A failed receipt never authorizes killing a live writer or deleting data.
use serde::Deserialize;
use std::{
    fs::File,
    io::Read,
    path::Path,
    time::{Duration, Instant},
};

const STALE_AFTER: Duration = Duration::from_secs(90);
const CONFIRM_FAILURE: Duration = Duration::from_secs(10);
const REPORT_COOLDOWN: Duration = Duration::from_secs(3600);
// Polls run every 10 seconds. A longer silence means this process did not run
// either: Windows counts sleep in `Instant` and suspends apps in standby.
const MAX_POLL_GAP: Duration = Duration::from_secs(30);

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Receipt {
    version: u8,
    pid: u32,
    run_id: String,
    sequence: u64,
    commits: u64,
    state: CaptureState,
    #[serde(default)]
    gap_cause: Option<String>,
}

/// Written by the tracker's own watchdog thread when sampling is late.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StallNote {
    version: u8,
    run_id: String,
    sequence: u64,
    step: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum CaptureState {
    Starting,
    Recording,
    Idle,
    Suppressed,
    Gap,
    Failed,
}

pub(crate) fn read_receipt(db: &Path) -> Option<Receipt> {
    let state = db.parent()?.join(".state");
    let pid: u32 = std::fs::read_to_string(state.join("tracker.pid"))
        .ok()?
        .trim()
        .parse()
        .ok()?;
    let receipt: Receipt =
        serde_json::from_slice(&read_small(&state.join("tracker.capture-health.json"))?).ok()?;
    if receipt.version != 1
        || receipt.pid != pid
        || pid == 0
        || receipt.sequence == 0
        || receipt.run_id.len() != 36
        || !receipt
            .run_id
            .bytes()
            .all(|c| c.is_ascii_hexdigit() || c == b'-')
        || receipt.commits > receipt.sequence
    {
        return None;
    }
    Some(receipt)
}

fn read_small(path: &Path) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    File::open(path).ok()?.take(4097).read_to_end(&mut bytes).ok()?;
    (bytes.len() <= 4096).then_some(bytes)
}

/// The tracker writes fixed codes. Anything else in the file is not sent.
fn fixed_code(value: &str) -> Option<String> {
    let valid = (1..=40).contains(&value.len())
        && value.bytes().all(|c| c.is_ascii_lowercase() || c == b'_');
    valid.then(|| value.to_string())
}

/// The step a stalled tracker is stuck in. `not_noted` means its watchdog
/// thread did not run either, or that it could not write its state files.
fn stalled_step(db: &Path, receipt: Option<&Receipt>) -> String {
    let note = || -> Option<StallNote> {
        let path = db.parent()?.join(".state").join("tracker.capture-stall.json");
        serde_json::from_slice(&read_small(&path)?).ok()
    };
    note()
        .filter(|note| {
            note.version == 1
                && receipt.is_some_and(|r| r.run_id == note.run_id && r.sequence == note.sequence)
        })
        .and_then(|note| fixed_code(&note.step))
        .unwrap_or_else(|| "not_noted".into())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Transition {
    Failed(&'static str),
    Recovered,
}

#[derive(Debug, Default)]
pub(crate) struct CaptureHealthMonitor {
    identity: Option<(u32, String)>,
    sequence: u64,
    /// Time this process was seen running, summed over consecutive polls.
    awake: Duration,
    observed_at: Option<Instant>,
    /// The latest silence longer than `MAX_POLL_GAP`, and when it ended.
    interruption: Option<(Duration, Duration)>,
    /// Both are points on the `awake` clock.
    progressed_at: Option<Duration>,
    unhealthy_since: Option<Duration>,
    last_report: Option<Instant>,
    reported_failure: bool,
}

impl CaptureHealthMonitor {
    pub(crate) fn reset_observation(&mut self) {
        self.identity = None;
        self.progressed_at = None;
        self.unhealthy_since = None;
        self.reported_failure = false;
    }

    /// Fixed codes and seconds that tell apart the causes of one report.
    pub(crate) fn failure_clues(
        &self,
        reason: &str,
        db: &Path,
        receipt: Option<&Receipt>,
    ) -> Vec<(&'static str, String)> {
        let mut clues = Vec::new();
        if reason == "gap" {
            let cause = receipt.and_then(|r| fixed_code(r.gap_cause.as_deref()?));
            clues.push(("capture_gap_cause", cause.unwrap_or_else(|| "unknown".into())));
        }
        if reason == "stalled" {
            clues.push(("capture_stalled_step", stalled_step(db, receipt)));
        }
        // Windows counts sleep in `Instant`; on a Mac this clock stops with it,
        // so a missing interruption there would say nothing.
        if cfg!(windows) {
            if let Some((length, ended)) = self.interruption {
                clues.push(("capture_last_sleep_seconds", length.as_secs().to_string()));
                clues.push(("capture_awake_since_sleep_seconds", (self.awake - ended).as_secs().to_string()));
            } else {
                clues.push(("capture_last_sleep_seconds", "none".into()));
            }
        }
        clues
    }

    pub(crate) fn observe(
        &mut self,
        receipt: Option<&Receipt>,
        now: Instant,
    ) -> Option<Transition> {
        // Time nobody ran is not evidence of a stalled tracker, so it is left
        // out. Awake time still adds up across sleeps: a tracker that stays
        // stuck is reported even if the computer keeps dozing off.
        if let Some(last) = self.observed_at.replace(now) {
            let gap = now.saturating_duration_since(last);
            if gap <= MAX_POLL_GAP {
                self.awake += gap;
            } else {
                self.interruption = Some((gap, self.awake));
            }
        }
        let awake = self.awake;
        if let Some(receipt) = receipt {
            let identity = (receipt.pid, receipt.run_id.clone());
            if self.identity.as_ref() != Some(&identity) || self.sequence != receipt.sequence {
                self.identity = Some(identity);
                self.sequence = receipt.sequence;
                self.progressed_at = Some(awake);
            }
        }
        // An older sidecar has no receipt protocol. Do not infer failure from
        // its absence; once observed, a disappearing receipt does expire.
        let last_progress = self.progressed_at?;
        let reason = if awake - last_progress >= STALE_AFTER {
            Some("stalled")
        } else {
            match receipt.map(|r| (r.state, r.commits)) {
                Some((CaptureState::Failed, _)) => Some("failed"),
                Some((CaptureState::Gap, _)) => Some("gap"),
                Some((CaptureState::Starting, _)) | Some((CaptureState::Recording, 0)) => {
                    Some("unconfirmed")
                }
                None => Some("unavailable"),
                _ => None,
            }
        };
        if let Some(reason) = reason {
            let since = *self.unhealthy_since.get_or_insert(awake);
            if awake - since >= CONFIRM_FAILURE
                && !self.reported_failure
                && self.last_report.map_or(true, |last| {
                    now.saturating_duration_since(last) >= REPORT_COOLDOWN
                })
            {
                self.last_report = Some(now);
                self.reported_failure = true;
                return Some(Transition::Failed(reason));
            }
            return None;
        }
        self.unhealthy_since = None;
        if std::mem::take(&mut self.reported_failure) {
            Some(Transition::Recovered)
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn receipt(sequence: u64, state: CaptureState) -> Receipt {
        Receipt {
            version: 1,
            pid: 1,
            run_id: "a".repeat(36),
            sequence,
            commits: 1,
            state,
            gap_cause: None,
        }
    }
    #[test]
    fn alive_but_stalled_capture_is_reported_once_and_success_recovers() {
        let mut monitor = CaptureHealthMonitor::default();
        let now = Instant::now();
        let r = receipt(1, CaptureState::Recording);
        // One report at 100 seconds, then silence through 120.
        assert_eq!(
            poll(&mut monitor, &r, now, 13),
            [(100, Transition::Failed("stalled"))]
        );
        assert_eq!(
            monitor.observe(
                Some(&receipt(2, CaptureState::Recording)),
                now + Duration::from_secs(130)
            ),
            Some(Transition::Recovered)
        );
    }
    /// Polls every 10 seconds from `from`, `count` times, on a fixed receipt.
    fn poll(
        monitor: &mut CaptureHealthMonitor,
        r: &Receipt,
        from: Instant,
        count: u64,
    ) -> Vec<(u64, Transition)> {
        (0..count)
            .filter_map(|i| {
                let at = Duration::from_secs(i * 10);
                monitor.observe(Some(r), from + at).map(|t| (i * 10, t))
            })
            .collect()
    }
    #[test]
    fn sleep_is_not_counted_as_a_stall_but_a_stall_after_waking_is() {
        for state in [CaptureState::Recording, CaptureState::Gap] {
            let mut monitor = CaptureHealthMonitor::default();
            let now = Instant::now();
            let before = receipt(1, state);
            assert_eq!(monitor.observe(Some(&before), now), None);
            // Standby wakes the app briefly, twice, before the tracker's next tick.
            let first_wake = now + Duration::from_secs(3600);
            let second_wake = first_wake + Duration::from_secs(1800);
            assert_eq!(monitor.observe(Some(&before), first_wake), None);
            assert_eq!(monitor.observe(Some(&before), second_wake), None);
            let after = receipt(2, CaptureState::Recording);
            let next = second_wake + Duration::from_secs(10);
            assert_eq!(monitor.observe(Some(&after), next), None);

            // The tracker never comes back after the next sleep.
            let stuck = next + Duration::from_secs(3600);
            assert_eq!(
                poll(&mut monitor, &after, stuck, 20),
                [(100, Transition::Failed("stalled"))]
            );
        }
    }
    #[test]
    fn stall_is_reported_even_when_the_computer_keeps_dozing_off() {
        // Awake for 30 seconds (four polls), asleep for five minutes, repeated.
        let mut monitor = CaptureHealthMonitor::default();
        let now = Instant::now();
        let r = receipt(1, CaptureState::Recording);
        let reports: Vec<_> = (0..6)
            .flat_map(|nap| {
                let from = now + Duration::from_secs(nap * 330);
                poll(&mut monitor, &r, from, 4)
                    .into_iter()
                    .map(move |(at, t)| (nap, at, t))
            })
            .collect();
        // 100 awake seconds end 10 seconds into the fourth waking period.
        assert_eq!(reports, [(3, 10, Transition::Failed("stalled"))]);
    }
    #[test]
    fn a_gap_seen_once_before_sleep_is_not_confirmed_by_the_sleep() {
        let mut monitor = CaptureHealthMonitor::default();
        let now = Instant::now();
        let gap = receipt(1, CaptureState::Gap);
        assert_eq!(monitor.observe(Some(&gap), now), None);
        let wake = now + Duration::from_secs(3600);
        assert_eq!(monitor.observe(Some(&gap), wake), None);
        // Still a gap after 10 awake seconds: a real one.
        assert_eq!(
            monitor.observe(Some(&gap), wake + CONFIRM_FAILURE),
            Some(Transition::Failed("gap"))
        );
    }
    #[test]
    fn sleep_after_a_reported_stall_is_not_a_recovery() {
        let mut monitor = CaptureHealthMonitor::default();
        let now = Instant::now();
        let r = receipt(1, CaptureState::Recording);
        assert_eq!(
            poll(&mut monitor, &r, now, 11),
            [(100, Transition::Failed("stalled"))]
        );
        let wake = now + Duration::from_secs(1800);
        assert_eq!(poll(&mut monitor, &r, wake, 3), []);
        assert_eq!(
            monitor.observe(
                Some(&receipt(2, CaptureState::Recording)),
                wake + Duration::from_secs(30)
            ),
            Some(Transition::Recovered)
        );
    }
    #[test]
    fn progress_without_success_is_not_healthy_and_repeats_are_limited() {
        let mut monitor = CaptureHealthMonitor::default();
        let now = Instant::now();
        assert_eq!(
            monitor.observe(Some(&receipt(1, CaptureState::Failed)), now),
            None
        );
        assert_eq!(
            monitor.observe(
                Some(&receipt(2, CaptureState::Failed)),
                now + CONFIRM_FAILURE
            ),
            Some(Transition::Failed("failed"))
        );
        assert_eq!(
            monitor.observe(
                Some(&receipt(3, CaptureState::Recording)),
                now + Duration::from_secs(20)
            ),
            Some(Transition::Recovered)
        );
        assert_eq!(
            monitor.observe(
                Some(&receipt(4, CaptureState::Failed)),
                now + Duration::from_secs(30)
            ),
            None
        );
        assert_eq!(
            monitor.observe(
                Some(&receipt(5, CaptureState::Failed)),
                now + Duration::from_secs(40)
            ),
            None
        );
    }
    #[test]
    fn idle_suppression_legacy_and_pause_are_not_failed_commits() {
        let mut monitor = CaptureHealthMonitor::default();
        let now = Instant::now();
        assert_eq!(monitor.observe(None, now), None);
        assert_eq!(monitor.observe(None, now + REPORT_COOLDOWN), None);
        for (i, state) in [CaptureState::Idle, CaptureState::Suppressed]
            .into_iter()
            .enumerate()
        {
            assert_eq!(
                monitor.observe(
                    Some(&receipt(i as u64 + 1, state)),
                    now + Duration::from_secs(i as u64 * 300)
                ),
                None
            );
        }
        monitor.reset_observation();
        assert_eq!(monitor.observe(None, now + REPORT_COOLDOWN), None);
    }
    #[test]
    fn rejects_wrong_pid_malformed_and_oversized_receipts() {
        let dir = tempfile::tempdir().unwrap();
        let state = dir.path().join(".state");
        std::fs::create_dir(&state).unwrap();
        std::fs::write(state.join("tracker.pid"), "42").unwrap();
        let db = dir.path().join("tracker.sqlite3");
        let valid = r#"{"version":1,"pid":42,"runId":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","sequence":2,"commits":1,"state":"recording"}"#;
        std::fs::write(state.join("tracker.capture-health.json"), valid).unwrap();
        assert!(read_receipt(&db).is_some());
        for invalid in [
            valid.replace("42", "43"),
            "{".into(),
            " ".repeat(4097),
            valid.replace("recording", "untrusted text"),
        ] {
            std::fs::write(state.join("tracker.capture-health.json"), invalid).unwrap();
            assert!(read_receipt(&db).is_none());
        }
    }
    #[test]
    fn a_report_names_its_cause_with_fixed_codes_only() {
        let dir = tempfile::tempdir().unwrap();
        let state = dir.path().join(".state");
        std::fs::create_dir(&state).unwrap();
        let db = dir.path().join("tracker.sqlite3");
        let monitor = CaptureHealthMonitor::default();
        let first = |reason: &str, r: &Receipt| monitor.failure_clues(reason, &db, Some(r))[0].clone();

        let mut gap = receipt(7, CaptureState::Gap);
        assert_eq!(first("gap", &gap), ("capture_gap_cause", "unknown".into()));
        gap.gap_cause = Some("no_window".into());
        assert_eq!(first("gap", &gap), ("capture_gap_cause", "no_window".into()));
        gap.gap_cause = Some("Jane's private title".into());
        assert_eq!(first("gap", &gap), ("capture_gap_cause", "unknown".into()));

        let stuck = receipt(7, CaptureState::Recording);
        let step = |text: String| {
            std::fs::write(state.join("tracker.capture-stall.json"), text).unwrap();
            first("stalled", &stuck)
        };
        let note = format!(
            r#"{{"version":1,"runId":"{}","sequence":7,"step":"foreground"}}"#,
            stuck.run_id
        );
        assert_eq!(first("stalled", &stuck), ("capture_stalled_step", "not_noted".into()));
        assert_eq!(step(note.clone()), ("capture_stalled_step", "foreground".into()));
        // A note from an earlier stall, another run or a damaged file is not evidence.
        for other in [
            note.replace(":7", ":6"),
            note.replace("aaaa", "bbbb"),
            note.replace("foreground", "C:/Users/jane"),
            "{".into(),
        ] {
            assert_eq!(step(other), ("capture_stalled_step", "not_noted".into()));
        }
    }
    #[cfg(windows)]
    #[test]
    fn a_report_says_how_long_ago_the_computer_slept() {
        let mut monitor = CaptureHealthMonitor::default();
        let now = Instant::now();
        let r = receipt(1, CaptureState::Recording);
        let clues = |m: &CaptureHealthMonitor| m.failure_clues("failed", Path::new("x"), Some(&r));
        monitor.observe(Some(&r), now);
        assert_eq!(clues(&monitor), [("capture_last_sleep_seconds", "none".into())]);
        let wake = now + Duration::from_secs(3600);
        poll(&mut monitor, &r, wake, 4);
        assert_eq!(
            clues(&monitor),
            [
                ("capture_last_sleep_seconds", "3600".into()),
                ("capture_awake_since_sleep_seconds", "30".into())
            ]
        );
    }
}
