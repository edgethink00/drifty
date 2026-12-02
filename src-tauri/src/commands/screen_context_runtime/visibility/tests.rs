use super::super::backend::GuardedBackend;
use super::*;
use drifty_screen_context_core::{
    activity_reader::{ActivityResolver, CapturedActivityHint},
    Frame, LocalActivityRecordRef, Privacy, SurfaceFacts, SurfaceIdentity, Visibility,
};
use std::sync::atomic::AtomicUsize;
use zeroize::Zeroizing;
struct OwnedCapture;
impl CaptureBackend for OwnedCapture {
    fn capture(
        &self,
        _: &CapturePolicy,
        _: &Cancellation,
    ) -> Result<NativeCapture, CaptureFailure> {
        let facts = SurfaceFacts {
            identity: SurfaceIdentity {
                pid: 7,
                process_birth: 1,
                window_id: 2,
                app_id: "owned.editor".into(),
                document_id: "owned-test".into(),
                document_generation: 1,
            },
            permission: true,
            foreground: true,
            interactive: true,
            protected: false,
            privacy: Privacy::NotBrowser,
            app_name: None,
            visibility: Visibility::Visible,
        };
        let frame=Frame::from_png(STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAADklEQVR4nGPQggIGGAMAF7ICochlLlkAAAAASUVORK5CYII=").unwrap()).unwrap();
        Ok(NativeCapture {
            before: facts.clone(),
            after: facts,
            observed_at_ms: unix_millis().unwrap(),
            text: TextEvidence::not_requested(),
            frame,
            activity_hint: Some(
                drifty_screen_context_core::native::WindowTitleDigest::parse("a".repeat(64))
                    .unwrap(),
            ),
            site_admitted: false,
        })
    }
}
struct Reader {
    row: Mutex<Option<LocalActivityRecordRef>>,
    calls: AtomicUsize,
}
impl ActivityResolver for Reader {
    fn resolve_capture(
        &self,
        _: &CapturedActivityHint,
        current: &dyn Fn() -> bool,
    ) -> Result<Option<LocalActivityRecordRef>, Error> {
        assert!(current());
        Ok(self.row.lock().unwrap().clone())
    }
    fn read_current(
        &self,
        _: &[String],
        current: &dyn Fn() -> bool,
    ) -> Result<Vec<LocalActivityRecordRef>, Error> {
        assert!(current());
        self.calls.fetch_add(1, Ordering::Relaxed);
        Ok(self.row.lock().unwrap().clone().into_iter().collect())
    }
    fn reset(&self) {}
}
fn lease_id() -> AccountLeaseId {
    serde_json::from_value(serde_json::json!("a9db1b29-80fb-4104-9272-46e0845a4774")).unwrap()
}
fn fixture(root: &std::path::Path) -> (ScreenContextService, Arc<Reader>) {
    let now = unix_millis().unwrap();
    let row:LocalActivityRecordRef=serde_json::from_value(serde_json::json!({"recordId":"1","segmentUid":"f26d8c10-cb09-4c98-a3e3-3744216aab1e","identityDigest":"a".repeat(64),"startedAtMs":now-10000,"endedAtMs":now+10000})).unwrap();
    let store = EvidenceStore::open(
        root,
        ScopeId::from_profile("owned-visible-evidence").unwrap(),
        Zeroizing::new([7; 32]),
        Retention::default(),
        now,
    )
    .unwrap();
    let reader = Arc::new(Reader {
        row: Mutex::new(Some(row)),
        calls: AtomicUsize::new(0),
    });
    let service =
        ScreenContextService::new_with_activity_resolver(Arc::new(OwnedCapture), reader.clone())
            .unwrap();
    service.replace_store(Some(store)).unwrap();
    service
        .set_policy(CapturePolicy {
            enabled: true,
            replay_enabled: true,
            allowed_apps: std::collections::BTreeSet::from(["owned.editor".into()]),
            ..CapturePolicy::default()
        })
        .unwrap();
    assert!(service.request_sample());
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        let page = service.list_page(None, 20).unwrap();
        if let Some(row) = page.records.first() {
            if service
                .read_metadata(row.id)
                .unwrap()
                .unwrap()
                .activity_binding
                .is_some()
            {
                break;
            }
        }
        assert!(
            Instant::now() < deadline,
            "owned synthetic capture did not bind"
        );
        thread::sleep(Duration::from_millis(2));
    }
    (service, reader)
}
#[test]
fn status_renewal_keeps_visibility_and_expiry_discards_before_stopping_queries() {
    let temp = tempfile::tempdir().unwrap();
    let (mut service, reader) = fixture(&temp.path().join("store"));
    let runtime = ScreenContextRuntime::default();
    let reply = service.list_review_evidence(None, 20).unwrap();
    runtime.watch_page(lease_id(), &reply).unwrap();
    drop(reply);
    runtime.visibility.lock().unwrap().until = Some(Instant::now() - Duration::from_secs(1));
    runtime.touch_visibility();
    assert_eq!(
        runtime
            .visibility
            .lock()
            .unwrap()
            .discard_if_stale(Instant::now() + Duration::from_secs(3), 0),
        None
    );
    let calls = reader.calls.load(Ordering::Relaxed);
    assert_eq!(
        runtime
            .visibility
            .lock()
            .unwrap()
            .discard_if_stale(Instant::now() + Duration::from_secs(6), 0),
        Some(lease_id())
    );
    assert!(!runtime.visibility.lock().unwrap().has_guard());
    assert_eq!(
        runtime
            .visibility
            .lock()
            .unwrap()
            .discard_if_stale(Instant::now() + Duration::from_secs(7), 0),
        None
    );
    assert_eq!(reader.calls.load(Ordering::Relaxed), calls);
    assert!(service.shutdown(Duration::from_millis(1100)));
}
#[test]
fn activity_removal_discards_visible_content_once_and_restoration_cannot_revive_it() {
    let temp = tempfile::tempdir().unwrap();
    let (mut service, reader) = fixture(&temp.path().join("store"));
    let runtime = ScreenContextRuntime::default();
    let reply = service.list_review_evidence(None, 20).unwrap();
    runtime.watch_page(lease_id(), &reply).unwrap();
    drop(reply);
    let saved = reader.row.lock().unwrap().take();
    assert_eq!(
        runtime
            .visibility
            .lock()
            .unwrap()
            .discard_if_stale(Instant::now(), 0),
        Some(lease_id())
    );
    *reader.row.lock().unwrap() = saved;
    let calls = reader.calls.load(Ordering::Relaxed);
    assert_eq!(
        runtime
            .visibility
            .lock()
            .unwrap()
            .discard_if_stale(Instant::now(), 0),
        None
    );
    assert_eq!(reader.calls.load(Ordering::Relaxed), calls);
    assert!(
        service.request_sample(),
        "Replay loss must leave capture admitted"
    );
    wait_guarded_job(&service, 2);
    assert_eq!(service.status().accepted, 2);
    assert_eq!(service.list_page(None, 20).unwrap().records.len(), 2);
    assert!(service.shutdown(Duration::from_millis(1100)));
}

#[test]
fn deliberate_client_mutations_forget_old_watches_without_an_extra_event_or_query() {
    let temp = tempfile::tempdir().unwrap();
    let (mut service, reader) = fixture(&temp.path().join("store"));
    let runtime = ScreenContextRuntime::default();
    let reply = service.list_review_evidence(None, 20).unwrap();
    runtime.watch_page(lease_id(), &reply).unwrap();
    runtime.forget_visibility_now();
    let calls = reader.calls.load(Ordering::Relaxed);
    let generation = runtime.visibility_generation.load(Ordering::Acquire);
    assert_eq!(
        runtime
            .visibility
            .lock()
            .unwrap()
            .discard_if_stale(Instant::now(), generation),
        None
    );
    assert!(!runtime.visibility.lock().unwrap().has_guard());
    assert_eq!(reader.calls.load(Ordering::Relaxed), calls);
    service.invalidate_observations();
    assert!(runtime.watch_page(lease_id(), &reply).is_err());
    assert_eq!(reader.calls.load(Ordering::Relaxed), calls);
    assert!(service.shutdown(Duration::from_millis(1100)));
}

// Exercise the service through the product wrapper: testing the core adapter
// alone cannot detect a wrapper that drops its empty-helper preparation signal.
#[derive(Default)]
struct RecyclingCapture {
    captures: AtomicUsize,
    empty_preparations: AtomicUsize,
    exhausted: AtomicBool,
}
impl CaptureBackend for RecyclingCapture {
    fn needs_idle_preparation(&self) -> bool {
        self.exhausted.load(Ordering::Acquire)
    }
    fn prepare(&self, _: &CapturePolicy, _: &Cancellation) -> Result<(), CaptureFailure> {
        if self.exhausted.swap(false, Ordering::AcqRel) {
            self.empty_preparations.fetch_add(1, Ordering::AcqRel);
        }
        Ok(())
    }
    fn capture(
        &self,
        policy: &CapturePolicy,
        cancel: &Cancellation,
    ) -> Result<NativeCapture, CaptureFailure> {
        let capture = OwnedCapture.capture(policy, cancel)?;
        if (self.captures.fetch_add(1, Ordering::AcqRel) + 1) % 8 == 0 {
            self.exhausted.store(true, Ordering::Release);
        }
        Ok(capture)
    }
}
fn guarded_service(root: &std::path::Path, backend: Arc<GuardedBackend>) -> ScreenContextService {
    let store = EvidenceStore::open(
        root,
        ScopeId::from_profile("owned-guarded-helper").unwrap(),
        Zeroizing::new([7; 32]),
        Retention::default(),
        unix_millis().unwrap(),
    )
    .unwrap();
    let service = ScreenContextService::new(backend).unwrap();
    service.replace_store(Some(store)).unwrap();
    service
        .set_policy(CapturePolicy {
            enabled: true,
            replay_enabled: true,
            allowed_apps: std::collections::BTreeSet::from(["owned.editor".into()]),
            ..CapturePolicy::default()
        })
        .unwrap();
    service
}
fn wait_guarded_job(service: &ScreenContextService, total: u64) {
    let until = Instant::now() + Duration::from_secs(2);
    while service.status().accepted + service.status().dropped < total {
        assert!(
            Instant::now() < until,
            "guarded service did not finish the requested job"
        );
        thread::sleep(Duration::from_millis(2));
    }
}
#[test]
fn guarded_backend_prepares_exhausted_helper_without_a_ninth_sample() {
    let temp = tempfile::tempdir().unwrap();
    let inner = Arc::new(RecyclingCapture::default());
    let backend = Arc::new(GuardedBackend {
        screen_recording_allowed: || true,
        inner: inner.clone(),
        suspended: Arc::new(AtomicBool::new(false)),
    });
    let mut service = guarded_service(temp.path(), backend);
    for expected in 1..=8 {
        assert!(service.request_sample());
        wait_guarded_job(&service, expected);
    }
    let until = Instant::now() + Duration::from_secs(1);
    while inner.empty_preparations.load(Ordering::Acquire) == 0 && Instant::now() < until {
        thread::sleep(Duration::from_millis(2));
    }
    let empty = inner.empty_preparations.load(Ordering::Acquire);
    assert!(service.shutdown(Duration::from_millis(1100)));
    assert_eq!(empty, 1, "product wrapper lost the exhausted-helper signal");
    assert_eq!(inner.captures.load(Ordering::Acquire), 8);
    assert_eq!(service.status().accepted, 8);
    assert_eq!(service.status().dropped, 0);
}
#[test]
fn guarded_backend_suspension_blocks_preparation_and_capture_until_resumed() {
    let temp = tempfile::tempdir().unwrap();
    let inner = Arc::new(RecyclingCapture::default());
    inner.exhausted.store(true, Ordering::Release);
    let suspended = Arc::new(AtomicBool::new(true));
    let backend = Arc::new(GuardedBackend {
        screen_recording_allowed: || true,
        inner: inner.clone(),
        suspended: suspended.clone(),
    });
    let mut service = guarded_service(temp.path(), backend.clone());
    assert!(!backend.needs_idle_preparation());
    assert!(service.request_sample());
    wait_guarded_job(&service, 1);
    assert_eq!(
        service.status().last_failure,
        Some(CaptureFailure::Protected)
    );
    assert_eq!(inner.empty_preparations.load(Ordering::Acquire), 0);
    assert_eq!(inner.captures.load(Ordering::Acquire), 0);
    suspended.store(false, Ordering::Release);
    let forwards_after_resume = backend.needs_idle_preparation();
    assert!(service.request_sample());
    wait_guarded_job(&service, 2);
    assert!(service.shutdown(Duration::from_millis(1100)));
    assert!(
        forwards_after_resume,
        "resumed wrapper must preserve pending preparation"
    );
    assert_eq!(inner.empty_preparations.load(Ordering::Acquire), 1);
    assert_eq!(inner.captures.load(Ordering::Acquire), 1);
    assert_eq!(service.status().accepted, 1);
    assert_eq!(service.status().dropped, 1);
}

#[test]
fn input_inactivity_and_resume_keep_saved_evidence_but_explicit_pause_revokes_it() {
    let temp = tempfile::tempdir().unwrap();
    let (mut service, reader) = fixture(&temp.path().join("store"));
    let runtime = ScreenContextRuntime::default();
    let reply = service.list_review_evidence(None, 20).unwrap();
    runtime.watch_page(lease_id(), &reply).unwrap();
    assert!(!runtime.update_capture_suspension(&service, false, false));
    assert!(!service.request_sample(), "idle must block new capture");
    assert!(
        serde_json::to_value(&reply).is_ok(),
        "idle discarded saved evidence"
    );
    assert_eq!(
        runtime
            .visibility
            .lock()
            .unwrap()
            .discard_if_stale(Instant::now(), 0),
        None
    );
    assert!(runtime.update_capture_suspension(&service, false, true));
    assert!(
        serde_json::to_value(&reply).is_ok(),
        "resume discarded saved evidence"
    );
    assert!(reader.calls.load(Ordering::Relaxed) > 0);
    assert!(!runtime.update_capture_suspension(&service, true, true));
    assert!(
        serde_json::to_value(&reply).is_err(),
        "explicit pause must still revoke"
    );
    assert!(service.shutdown(Duration::from_millis(1100)));
}

#[test]
fn guarded_backend_forwards_general_capability_and_respects_pause_without_legacy_fallback() {
    struct SceneOnly(AtomicUsize);
    impl CaptureBackend for SceneOnly {
        fn supports_scene_capture(&self) -> bool {
            true
        }
        fn supports_deferred_scene_ocr(&self) -> bool {
            true
        }
        fn capture(
            &self,
            _: &CapturePolicy,
            _: &Cancellation,
        ) -> Result<NativeCapture, CaptureFailure> {
            panic!("a general-screen job reached the document backend")
        }
        fn capture_scene(
            &self,
            _: &CapturePolicy,
            _: &Cancellation,
        ) -> Result<drifty_screen_context_core::NativeSceneCapture, CaptureFailure> {
            self.0.fetch_add(1, Ordering::AcqRel);
            Err(CaptureFailure::NoText)
        }
    }
    let temp = tempfile::tempdir().unwrap();
    let inner = Arc::new(SceneOnly(AtomicUsize::new(0)));
    let suspended = Arc::new(AtomicBool::new(true));
    let backend = Arc::new(GuardedBackend {
        screen_recording_allowed: || true,
        inner: inner.clone(),
        suspended: suspended.clone(),
    });
    assert!(backend.supports_scene_capture() && backend.supports_deferred_scene_ocr());
    let mut service = guarded_service(temp.path(), backend);
    service
        .set_policy(CapturePolicy {
            scope: drifty_screen_context_core::CaptureScope::ActiveDisplayScene,
            enabled: true,
            replay_enabled: true,
            ..Default::default()
        })
        .unwrap();
    assert!(service.request_sample());
    wait_guarded_job(&service, 1);
    assert_eq!(
        service.status().last_failure,
        Some(CaptureFailure::Protected)
    );
    assert_eq!(inner.0.load(Ordering::Acquire), 0);
    suspended.store(false, Ordering::Release);
    assert!(service.request_sample());
    wait_guarded_job(&service, 2);
    assert_eq!(service.status().last_failure, Some(CaptureFailure::NoText));
    assert_eq!(inner.0.load(Ordering::Acquire), 1);
    assert!(service.shutdown(Duration::from_millis(1100)));
}

#[test]
fn guarded_deferred_preparation_reaches_scene_backend_and_pause_discards_result() {
    use drifty_screen_context_core::{
        CaptureScope, NativeSceneCapture, SceneCaptureFacts, SceneRegion, TextSource, TextState,
    };
    struct Deferred {
        calls: Arc<AtomicUsize>,
        suspended: Arc<AtomicBool>,
        pause_during_prepare: bool,
    }
    impl CaptureBackend for Deferred {
        fn supports_scene_capture(&self) -> bool {
            true
        }
        fn supports_deferred_scene_ocr(&self) -> bool {
            true
        }
        fn capture(
            &self,
            _: &CapturePolicy,
            _: &Cancellation,
        ) -> Result<NativeCapture, CaptureFailure> {
            panic!("scene OCR must not reach the document backend")
        }
        fn capture_scene(
            &self,
            policy: &CapturePolicy,
            cancel: &Cancellation,
        ) -> Result<NativeSceneCapture, CaptureFailure> {
            let frame = OwnedCapture.capture(policy, cancel)?.frame;
            let facts: SceneCaptureFacts = serde_json::from_value(serde_json::json!({
                "identity": {"displayId":1,"observationEpoch":1,
                    "foreground":{"pid":7,"processBirth":1,"windowId":2,"appId":"owned.editor"},
                    "visibleApps":["owned.editor"],"foregroundRegion":{"x":0,"y":0,"width":2,"height":2},"textScope":"none"},
                "permission":true,"interactive":true,"inventoryComplete":true,
                "windows":[{"pid":7,"processBirth":1,"windowId":2,"appId":"owned.editor","privacy":"not_browser",
                    "protected":false,"sitePolicyKnown":true,"excludedSite":false}]
            })).unwrap();
            Ok(NativeSceneCapture {
                before: facts.clone(),
                after: facts,
                observed_at_ms: unix_millis().unwrap(),
                text: TextEvidence::not_requested(),
                frame,
                activity_hint: None,
            })
        }
        fn prepare_scene_ocr(
            &self,
            _: &CapturePolicy,
            _: &Cancellation,
        ) -> Result<(), CaptureFailure> {
            self.calls.fetch_add(1, Ordering::AcqRel);
            if self.pause_during_prepare {
                self.suspended.store(true, Ordering::Release);
            }
            Ok(())
        }
        fn recognize_scene(
            &self,
            _: &Frame,
            _: SceneRegion,
            _: &Cancellation,
        ) -> Result<TextEvidence, CaptureFailure> {
            assert!(!self.suspended.load(Ordering::Acquire));
            self.calls.fetch_add(1, Ordering::AcqRel);
            TextEvidence::new(
                TextSource::Ocr,
                TextState::Recognized,
                Zeroizing::new("owned OCR".into()),
            )
            .map_err(|_| CaptureFailure::Unavailable)
        }
    }
    for pause in [false, true] {
        let temp = tempfile::tempdir().unwrap();
        let calls = Arc::new(AtomicUsize::new(0));
        let suspended = Arc::new(AtomicBool::new(false));
        let backend = Arc::new(GuardedBackend {
            screen_recording_allowed: || true,
            inner: Arc::new(Deferred {
                calls: calls.clone(),
                suspended: suspended.clone(),
                pause_during_prepare: pause,
            }),
            suspended,
        });
        let mut service = guarded_service(temp.path(), backend);
        service
            .set_policy(CapturePolicy {
                scope: CaptureScope::ActiveDisplayScene,
                enabled: true,
                replay_enabled: true,
                ocr_enabled: true,
                ..Default::default()
            })
            .unwrap();
        assert!(service.request_sample());
        wait_guarded_job(&service, 1);
        let until = Instant::now() + Duration::from_secs(2);
        while calls.load(Ordering::Acquire) < if pause { 1 } else { 2 } {
            assert!(
                Instant::now() < until,
                "deferred preparation did not reach product adapter"
            );
            thread::sleep(Duration::from_millis(2));
        }
        assert!(service.shutdown(Duration::from_millis(1100)));
        assert_eq!(calls.load(Ordering::Acquire), if pause { 1 } else { 2 });
    }
}

#[test]
fn guarded_backend_skips_new_capture_when_the_os_permission_is_off() {
    let temp = tempfile::tempdir().unwrap();
    let inner = Arc::new(RecyclingCapture::default());
    inner.exhausted.store(true, Ordering::Release);
    let backend = Arc::new(GuardedBackend {
        inner: inner.clone(),
        suspended: Arc::new(AtomicBool::new(false)),
        screen_recording_allowed: || false,
    });
    assert!(!backend.needs_idle_preparation());
    let mut service = guarded_service(temp.path(), backend);
    assert!(service.request_sample());
    wait_guarded_job(&service, 1);
    assert_eq!(service.status().last_failure, Some(CaptureFailure::Permission));
    assert_eq!(inner.empty_preparations.load(Ordering::Acquire), 0);
    assert_eq!(inner.captures.load(Ordering::Acquire), 0);
    assert!(service.shutdown(Duration::from_millis(1100)));
}
