//! Source-aware real-child contract/lifecycle controls. No screen APIs.
use drifty_screen_context_core::{
    activity_reader::{ActivityResolver, CapturedActivityHint},
    lease::AccountGate,
    native::PreparedNativeHelperBackend,
    store::EvidenceStore,
    *,
};
use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

fn service(root: &Path, mode: &str, ocr: bool, visible: bool) -> ScreenContextService {
    service_version(root, mode, ocr, visible, 2)
}
fn service_version(
    root: &Path,
    mode: &str,
    ocr: bool,
    visible: bool,
    version: u32,
) -> ScreenContextService {
    let binary = fixture_binary(root, mode, version);
    let backend = if version == 3 {
        PreparedNativeHelperBackend::from_activity_resource(&binary)
    } else {
        PreparedNativeHelperBackend::from_source_resource(&binary)
    }
    .unwrap()
    .require_document("1".repeat(64))
    .unwrap();
    let service = ScreenContextService::new(Arc::new(backend)).unwrap();
    service
        .replace_store(Some(
            EvidenceStore::open(
                &root.join("store"),
                ScopeId::from_profile("owned-source-profile").unwrap(),
                zeroize::Zeroizing::new([7; 32]),
                Retention::default(),
                unix_millis().unwrap(),
            )
            .unwrap(),
        ))
        .unwrap();
    service
        .set_policy(CapturePolicy {
            enabled: true,
            replay_enabled: !ocr && !visible,
            ocr_enabled: ocr,
            visible_text_enabled: visible,
            allowed_apps: BTreeSet::from(["owned.editor".into()]),
            ..CapturePolicy::default()
        })
        .unwrap();
    service
}
fn fixture_binary(root: &Path, mode: &str, version: u32) -> PathBuf {
    let binary = root.join(format!(
        "{}-fixture-{mode}{}",
        if version == 3 { "activity" } else { "source" },
        std::env::consts::EXE_SUFFIX
    ));
    std::fs::copy(
        env!("CARGO_BIN_EXE_screen-context-protocol-fixture"),
        &binary,
    )
    .unwrap();
    binary
}

fn wait(service: &ScreenContextService) -> CaptureStatus {
    let deadline =
        Instant::now() + PREPARATION_DEADLINE + CAPTURE_DEADLINE + Duration::from_secs(1);
    loop {
        let status = service.status();
        if !status.running && !status.pending {
            return status;
        }
        assert!(
            Instant::now() < deadline,
            "source-aware helper did not settle"
        );
        std::thread::sleep(Duration::from_millis(5));
    }
}
fn reaped(root: &Path) {
    for pid in std::fs::read_to_string(root.join("pids.txt"))
        .unwrap()
        .lines()
        .map(|s| s.parse::<u32>().unwrap())
    {
        #[cfg(unix)]
        {
            assert_eq!(
                unsafe { libc::waitpid(pid as i32, std::ptr::null_mut(), libc::WNOHANG) },
                -1
            );
            assert_eq!(
                std::io::Error::last_os_error().raw_os_error(),
                Some(libc::ECHILD)
            );
        }
        #[cfg(windows)]
        unsafe {
            use windows_sys::Win32::{
                Foundation::CloseHandle,
                System::Threading::{
                    GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
                },
            };
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if !handle.is_null() {
                let mut code = 259;
                assert_ne!(GetExitCodeProcess(handle, &mut code), 0);
                CloseHandle(handle);
                assert_ne!(code, 259);
            }
        }
    }
}

#[test]
fn native_v2_preserves_source_for_each_requested_mode_without_retaining_text_only_frames() {
    for (ocr, visible, source) in [
        (false, true, TextSource::Accessibility),
        (true, false, TextSource::Ocr),
        (true, true, TextSource::Accessibility),
        (false, false, TextSource::None),
    ] {
        let temp = tempfile::tempdir().unwrap();
        let mut service = service(temp.path(), "normal", ocr, visible);
        assert!(service.request_sample());
        let status = wait(&service);
        assert_eq!(status.accepted, 1, "{:?}", status.last_failure);
        let rows = service.list_page(None, 10).unwrap().records;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].text_source, source);
        assert_eq!(rows[0].frame_retained, source == TextSource::None);
        let metadata = service.read_metadata(rows[0].id).unwrap().unwrap();
        assert_eq!(metadata.text.source(), source);
        assert_eq!(metadata.text.is_empty(), source == TextSource::None);
        assert!(service.shutdown(Duration::from_millis(1100)));
        reaped(temp.path());
    }
}

#[test]
fn legacy_or_missing_or_unrequested_sources_never_store_evidence() {
    for mode in [
        "legacy-ready",
        "legacy-result",
        "missing-source",
        "wrong-source",
    ] {
        let temp = tempfile::tempdir().unwrap();
        let mut service = service(temp.path(), mode, false, true);
        assert!(service.request_sample());
        let status = wait(&service);
        assert_eq!(status.accepted, 0, "{mode}");
        assert_eq!(status.dropped, 1, "{mode}");
        assert!(
            service.list_page(None, 10).unwrap().records.is_empty(),
            "{mode}"
        );
        if mode == "legacy-ready" {
            assert!(!temp.path().join("admitted.txt").exists());
        }
        assert!(service.shutdown(Duration::from_millis(1100)));
        reaped(temp.path());
    }
}

#[test]
fn native_v3_title_or_explicit_no_hint_keeps_capture_unlinked_and_reuses_its_child() {
    for mode in ["normal", "no-title"] {
        let temp = tempfile::tempdir().unwrap();
        let mut service = service_version(temp.path(), mode, false, true, 3);
        for accepted in 1..=2 {
            assert!(service.request_sample());
            assert_eq!(wait(&service).accepted, accepted);
        }
        let rows = service.list_page(None, 10).unwrap().records;
        assert_eq!(rows.len(), 2);
        for row in rows {
            let metadata = service.read_metadata(row.id).unwrap().unwrap();
            assert!(metadata.tracker_record_id.is_none());
            assert_eq!(metadata.text.source(), TextSource::Accessibility);
        }
        assert_eq!(
            std::fs::read_to_string(temp.path().join("pids.txt"))
                .unwrap()
                .lines()
                .count(),
            1
        );
        assert!(service.shutdown(Duration::from_millis(1100)));
        reaped(temp.path());
    }
}

#[test]
fn native_v3_mixed_versions_or_mutated_incomplete_title_proof_never_store_evidence() {
    for mode in [
        "legacy-ready",
        "source-ready",
        "missing-pre-hint",
        "bad-pre-digest",
        "unknown-pre-hint",
        "legacy-result",
        "source-result",
        "changed-title",
        "changed-before-title",
        "bad-result-digest",
        "missing-result-hint",
        "unknown-result-hint",
        "wrong-result-version",
        "source-footer",
        "wrong-footer",
        "trailing-output",
        "early-output",
        "wrong-document",
    ] {
        let temp = tempfile::tempdir().unwrap();
        let mut service = service_version(temp.path(), mode, false, true, 3);
        assert!(service.request_sample());
        let status = wait(&service);
        assert_eq!(status.accepted, 0, "{mode}");
        assert_eq!(status.dropped, 1, "{mode}");
        assert!(
            service.list_page(None, 10).unwrap().records.is_empty(),
            "{mode}"
        );
        if [
            "legacy-ready",
            "source-ready",
            "missing-pre-hint",
            "bad-pre-digest",
            "unknown-pre-hint",
            "early-output",
            "wrong-document",
        ]
        .contains(&mode)
        {
            assert!(!temp.path().join("admitted.txt").exists(), "{mode}");
        }
        assert!(service.shutdown(Duration::from_millis(1100)));
        reaped(temp.path());
    }
}

struct MemoryActivity {
    record: LocalActivityRecordRef,
    browser_proof_reads: AtomicUsize,
    browser_proofs: usize,
}

impl ActivityResolver for MemoryActivity {
    fn resolve_capture(
        &self,
        hint: &CapturedActivityHint,
        current: &dyn Fn() -> bool,
    ) -> Result<Option<LocalActivityRecordRef>, Error> {
        assert!(current());
        assert!(self.record.contains(hint.observed_at_ms));
        assert_eq!(hint.title_digest.as_str(), "a".repeat(64));
        if hint.app_key == "com.apple.Safari"
            && self.browser_proof_reads.fetch_add(1, Ordering::Relaxed) >= self.browser_proofs
        {
            return Ok(None);
        }
        Ok(Some(self.record.clone()))
    }

    fn read_current(
        &self,
        ids: &[String],
        current: &dyn Fn() -> bool,
    ) -> Result<Vec<LocalActivityRecordRef>, Error> {
        assert!(current());
        assert_eq!(ids, &["7"]);
        Ok(vec![self.record.clone()])
    }

    fn reset(&self) {}
}

#[test]
fn document_capture_feeds_memory_only_after_browser_proof_before_and_after_go() {
    for (mode, browser_proofs, expected, got_go) in [
        ("normal", 0, Some("owned.editor"), true),
        ("memory-browser", 3, Some("com.apple.Safari"), true),
        ("memory-browser", 0, None, false),
        ("memory-browser", 1, None, true),
    ] {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let executable = fixture_binary(root, mode, 3);
        let backend = PreparedNativeHelperBackend::from_activity_resource(&executable).unwrap();
        let now = unix_millis().unwrap();
        let activity = Arc::new(MemoryActivity {
            record: serde_json::from_value(serde_json::json!({
                "recordId": "7",
                "segmentUid": "f26d8c10-cb09-4c98-a3e3-3744216aab1e",
                "identityDigest": "a".repeat(64),
                "startedAtMs": now - 60_000,
                "endedAtMs": now + 60_000,
                "siteDigest": "b".repeat(64),
            }))
            .unwrap(),
            browser_proofs,
            browser_proof_reads: AtomicUsize::new(0),
        });
        let mut service = ScreenContextService::new_account_bound_with_activity_resolver(
            Arc::new(backend),
            activity,
        )
        .unwrap();
        let gate = AccountGate::default();
        let scope = ScopeId::from_profile("owned-memory-input").unwrap();
        let id = gate
            .bind_verified(
                gate.begin_transition().unwrap(),
                scope.clone(),
                Instant::now() + Duration::from_secs(30),
            )
            .unwrap();
        service.bind_account_lease(gate.read(id).unwrap()).unwrap();
        let store = EvidenceStore::open(
            &root.join("store"),
            scope,
            zeroize::Zeroizing::new([7; 32]),
            Retention::default(),
            now,
        )
        .unwrap();
        service.replace_store(Some(store)).unwrap();
        service
            .set_policy(CapturePolicy {
                enabled: true,
                replay_enabled: true,
                ocr_enabled: true,
                visible_text_enabled: true,
                all_apps: true,
                ..CapturePolicy::default()
            })
            .unwrap();
        assert!(service.request_sample());
        let status = wait(&service);
        assert_eq!(root.join("admitted.txt").exists(), got_go);
        assert_eq!(
            status.accepted,
            u64::from(expected.is_some()),
            "{mode}: {status:?}"
        );
        assert_eq!(
            status.last_failure,
            expected.is_none().then_some(CaptureFailure::Excluded)
        );
        if expected.is_some() {
            let stored = service.list_page(None, 10).unwrap().records;
            assert_eq!(stored.len(), 1);
            let deadline = Instant::now() + Duration::from_secs(2);
            while service
                .read_metadata(stored[0].id)
                .unwrap()
                .unwrap()
                .activity_binding
                .is_none()
            {
                assert!(
                    Instant::now() < deadline,
                    "capture never bound to the activity proof"
                );
                std::thread::sleep(Duration::from_millis(2));
            }
        }

        let mut selection = MemorySourceSelection::every_app(&BTreeSet::new(), 24).unwrap();
        let memory_inputs = service
            .read_memory_selection_page(None, &mut selection)
            .unwrap()
            .try_map(|page| {
                Ok(page
                    .records
                    .iter()
                    .map(|row| {
                        let document = memory_document(row).unwrap();
                        assert_eq!(row.text.state(), TextState::Recognized);
                        assert_eq!(row.text.as_str(), "owned source-aware fixture");
                        document.app_id.clone()
                    })
                    .collect::<Vec<_>>())
            })
            .unwrap();
        assert_eq!(
            serde_json::to_value(memory_inputs).unwrap(),
            serde_json::json!(expected.into_iter().collect::<Vec<_>>())
        );
        assert!(service.shutdown(Duration::from_millis(1100)));
        reaped(root);
    }
}

#[test]
fn native_v3_reports_apple_service_refusal_separately_from_a_missing_reply() {
    for (mode, reason) in [
        ("capture-service", CaptureFailure::CaptureService),
        ("hung-job", CaptureFailure::Deadline),
    ] {
        let temp = tempfile::tempdir().unwrap();
        let mut service = service_version(temp.path(), mode, true, true, 3);
        service.enable_capture_recovery();
        assert!(service.request_sample());
        let status = wait(&service);
        assert!(temp.path().join("admitted.txt").exists());
        assert_eq!(status.accepted, 0);
        assert_eq!(status.dropped, 1);
        assert_eq!(status.recovery, Some(CaptureRecoveryStatus::Retrying));
        assert_eq!(status.retry_cause, Some(reason));
        assert_eq!(
            status.last_drop,
            Some(CaptureDrop {
                reason,
                stage: CaptureStage::Capture
            })
        );
        assert!(service.list_page(None, 10).unwrap().records.is_empty());
        assert!(service.shutdown(Duration::from_millis(1100)));
        reaped(temp.path());
    }
}
