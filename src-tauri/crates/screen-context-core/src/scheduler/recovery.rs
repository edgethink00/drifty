use super::CaptureFailure;
use std::time::{Duration, Instant};

const RETRY_DELAYS: [Duration; 4] = [
    Duration::from_secs(60),
    Duration::from_secs(120),
    Duration::from_secs(300),
    Duration::from_secs(600),
];
const PERMISSION_RECHECK_DELAYS: [Duration; 3] = [
    Duration::from_secs(5),
    Duration::from_secs(15),
    Duration::from_secs(30),
];
const SCREEN_RECORDING_RECHECK_LIMIT: Duration = Duration::from_secs(300);
const ACCESSIBILITY_RECHECK_LIMIT: Duration = Duration::from_secs(30);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CaptureRecoveryStatus {
    Permission,
    Accessibility,
    Retrying,
}

#[derive(Default)]
pub(super) struct CaptureRecovery {
    status: Option<CaptureRecoveryStatus>,
    retry_cause: Option<CaptureFailure>,
    retry_at: Option<Instant>,
    failures: usize,
    permission_checks: usize,
}

impl CaptureRecovery {
    pub(super) fn status(&self) -> Option<CaptureRecoveryStatus> {
        self.status
    }

    pub(super) fn retry_cause(&self) -> Option<CaptureFailure> {
        self.retry_cause
    }

    pub(super) fn allows_request(&self, now: Instant) -> bool {
        self.status.is_none() || self.retry_at.is_some_and(|at| now >= at)
    }

    pub(super) fn checking_permission(&self) -> bool {
        matches!(
            self.status,
            Some(CaptureRecoveryStatus::Permission | CaptureRecoveryStatus::Accessibility)
        )
    }

    fn wait_for_permission(&mut self, now: Instant, status: CaptureRecoveryStatus) {
        self.status = Some(status);
        self.retry_cause = None;
        // A running macOS process can retain its previous Accessibility result.
        // Keep the helper's prompt-free checks frequent enough to notice a grant.
        let limit = if status == CaptureRecoveryStatus::Accessibility {
            ACCESSIBILITY_RECHECK_LIMIT
        } else {
            SCREEN_RECORDING_RECHECK_LIMIT
        };
        let delay = PERMISSION_RECHECK_DELAYS
            .get(self.permission_checks)
            .copied()
            .unwrap_or(limit);
        self.retry_at = Some(now + delay);
    }

    pub(super) fn recheck_on_activation(&mut self, now: Instant) {
        if self.retry_at.is_some_and(|due| due > now) {
            self.retry_at = Some(now);
        }
    }

    pub(super) fn observe_permission_check(
        &mut self,
        now: Instant,
        result: Result<(), CaptureFailure>,
    ) {
        // Keep the budget until capture succeeds. A positive status query
        // followed by another capture refusal must not restart it.
        self.permission_checks = (self.permission_checks + 1).min(PERMISSION_RECHECK_DELAYS.len());
        match result {
            Ok(()) => {
                self.status = None;
                self.retry_at = None;
            }
            Err(failure) => {
                let status = match failure {
                    CaptureFailure::Permission => CaptureRecoveryStatus::Permission,
                    CaptureFailure::AccessibilityPermission => CaptureRecoveryStatus::Accessibility,
                    _ => self.status.expect("permission recheck in progress"),
                };
                self.wait_for_permission(now, status);
            }
        }
    }

    pub(super) fn observe(&mut self, now: Instant, result: Result<(), CaptureFailure>) {
        match result {
            Ok(()) => *self = Self::default(),
            Err(CaptureFailure::Permission) => {
                self.wait_for_permission(now, CaptureRecoveryStatus::Permission);
            }
            Err(CaptureFailure::AccessibilityPermission) => {
                self.wait_for_permission(now, CaptureRecoveryStatus::Accessibility);
            }
            Err(cause @ (CaptureFailure::CaptureService | CaptureFailure::Deadline)) => {
                self.retry_cause = Some(cause);
                self.retry_at = Some(now + RETRY_DELAYS[self.failures]);
                self.failures = (self.failures + 1).min(RETRY_DELAYS.len() - 1);
                self.status = Some(CaptureRecoveryStatus::Retrying);
            }
            // Excluded windows, focus changes and cancellation say nothing
            // about the health of the system capture service.
            Err(_) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::{lock, CaptureDrop, CaptureStage, CAPTURE_DEADLINE};
    use super::*;
    use crate::{
        unix_millis, Cancellation, CaptureBackend, CapturePolicy, NativeCapture,
        ScreenContextService,
    };
    use std::{
        collections::BTreeSet,
        sync::{
            atomic::{AtomicUsize, Ordering},
            mpsc, Arc, Mutex,
        },
        thread,
    };

    struct MissingPermission;

    impl CaptureBackend for MissingPermission {
        fn capture(
            &self,
            _: &CapturePolicy,
            _: &Cancellation,
        ) -> Result<NativeCapture, CaptureFailure> {
            Err(CaptureFailure::Permission)
        }
    }

    fn active_service(
        backend: Arc<dyn CaptureBackend>,
    ) -> (tempfile::TempDir, ScreenContextService) {
        let directory = tempfile::tempdir().unwrap();
        let store = crate::tests::open(&directory.path().join("evidence"), unix_millis().unwrap());
        let service = ScreenContextService::new(backend).unwrap();
        service.enable_capture_recovery();
        service.replace_store(Some(store)).unwrap();
        service
            .set_policy(CapturePolicy {
                enabled: true,
                replay_enabled: true,
                allowed_apps: BTreeSet::from(["owned.editor".into()]),
                ..CapturePolicy::default()
            })
            .unwrap();
        service.resume_capture().unwrap();
        (directory, service)
    }

    fn wait_for(mut condition: impl FnMut() -> bool) {
        let deadline = Instant::now() + Duration::from_secs(4);
        while !condition() {
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(1));
        }
    }

    fn make_retry_due(service: &ScreenContextService) {
        lock(&service.shared).recovery.as_mut().unwrap().retry_at = Some(Instant::now());
    }

    #[test]
    fn worker_refusal_with_unavailable_checks_retries_without_capturing() {
        let (_directory, service) = active_service(Arc::new(MissingPermission));
        assert!(service.request_sample());
        wait_for(|| service.status().recovery.is_some());
        assert_eq!(
            service.status().recovery,
            Some(CaptureRecoveryStatus::Permission)
        );
        assert!(!service.request_sample());
        for expected in 1..=PERMISSION_RECHECK_DELAYS.len() {
            make_retry_due(&service);
            assert!(service.request_sample());
            wait_for(|| {
                lock(&service.shared)
                    .recovery
                    .as_ref()
                    .unwrap()
                    .permission_checks
                    == expected
            });
            assert_eq!(
                service.status().dropped,
                1,
                "permission checks must not capture"
            );
        }
        assert!(!service.request_sample());
        assert!(service.list_page(None, 20).unwrap().records.is_empty());
        make_retry_due(&service);
        assert!(service.request_sample());
        wait_for(|| !service.status().running && !service.status().pending);
        assert_eq!(service.status().dropped, 1);
        assert_eq!(
            service.status().last_drop,
            Some(CaptureDrop {
                reason: CaptureFailure::Permission,
                stage: CaptureStage::Capture,
            }),
        );
    }

    #[derive(Default)]
    struct PreparationTimeout(AtomicUsize);

    impl CaptureBackend for PreparationTimeout {
        fn prepare(&self, _: &CapturePolicy, _: &Cancellation) -> Result<(), CaptureFailure> {
            match self.0.fetch_add(1, Ordering::Relaxed) {
                0 => Err(CaptureFailure::Deadline),
                _ => Ok(()),
            }
        }

        fn capture(
            &self,
            _: &CapturePolicy,
            _: &Cancellation,
        ) -> Result<NativeCapture, CaptureFailure> {
            Err(CaptureFailure::Excluded)
        }
    }

    #[test]
    fn retrying_preserves_the_actual_drop_and_its_stage() {
        let (_directory, service) = active_service(Arc::new(PreparationTimeout::default()));
        assert!(service.request_sample());
        wait_for(|| service.status().dropped == 1);
        let status = service.status();
        assert_eq!(status.recovery, Some(CaptureRecoveryStatus::Retrying));
        assert_eq!(
            status.last_drop,
            Some(CaptureDrop {
                reason: CaptureFailure::Deadline,
                stage: CaptureStage::Preparation,
            }),
        );

        make_retry_due(&service);
        assert!(service.request_sample());
        wait_for(|| service.status().dropped == 2);
        let status = service.status();
        assert_eq!(status.recovery, Some(CaptureRecoveryStatus::Retrying));
        assert_eq!(status.retry_cause, Some(CaptureFailure::Deadline));
        assert_eq!(
            status.last_drop,
            Some(CaptureDrop {
                reason: CaptureFailure::Excluded,
                stage: CaptureStage::Capture,
            }),
        );
        service.resume_capture().unwrap();
        assert_eq!(service.status().recovery, None);
        assert_eq!(service.status().retry_cause, None);
        assert_eq!(service.status().last_drop, status.last_drop);
        service.replace_store(None).unwrap();
        assert_eq!(service.status().last_drop, None);
    }

    #[derive(Default)]
    struct TransientRefusal(AtomicUsize);
    impl CaptureBackend for TransientRefusal {
        fn check_capture_permissions(&self, _: &Cancellation) -> Result<(), CaptureFailure> {
            Ok(())
        }

        fn capture(
            &self,
            _: &CapturePolicy,
            _: &Cancellation,
        ) -> Result<NativeCapture, CaptureFailure> {
            match self.0.fetch_add(1, Ordering::Relaxed) {
                0 => Err(CaptureFailure::AccessibilityPermission),
                _ => Err(CaptureFailure::Excluded),
            }
        }
    }

    #[test]
    fn worker_rechecks_permission_before_resuming_the_normal_capture_path() {
        let (_directory, service) = active_service(Arc::new(TransientRefusal::default()));
        assert!(service.request_sample());
        wait_for(|| service.status().recovery == Some(CaptureRecoveryStatus::Accessibility));
        assert!(!service.request_sample());
        make_retry_due(&service);
        service.set_capture_suspended(true).unwrap();
        assert!(!service.request_sample());
        service.set_capture_suspended(false).unwrap();
        assert!(service.request_sample());
        wait_for(|| service.status().last_failure == Some(CaptureFailure::Excluded));
        assert_eq!(service.status().recovery, None);
    }

    struct LateCapture {
        started: mpsc::Sender<Instant>,
        release: Mutex<mpsc::Receiver<()>>,
        calls: AtomicUsize,
    }
    impl CaptureBackend for LateCapture {
        fn capture(
            &self,
            _: &CapturePolicy,
            cancel: &Cancellation,
        ) -> Result<NativeCapture, CaptureFailure> {
            if self.calls.fetch_add(1, Ordering::Relaxed) == 0 {
                self.started.send(cancel.deadline()).unwrap();
                self.release
                    .lock()
                    .unwrap()
                    .recv_timeout(CAPTURE_DEADLINE + Duration::from_secs(3))
                    .unwrap();
                return Err(CaptureFailure::Deadline);
            }
            Err(CaptureFailure::Excluded)
        }
    }

    #[test]
    fn stale_deadline_after_lock_preserves_the_pending_capture_after_unlock() {
        let (started, capturing) = mpsc::channel();
        let (release, finish) = mpsc::channel();
        let (_directory, service) = active_service(Arc::new(LateCapture {
            started,
            release: Mutex::new(finish),
            calls: AtomicUsize::new(0),
        }));
        assert!(service.request_sample());
        let deadline = capturing.recv_timeout(Duration::from_secs(2)).unwrap();
        service.set_capture_suspended(true).unwrap();
        service.set_capture_suspended(false).unwrap();
        assert!(service.request_sample());
        wait_for(|| Instant::now() >= deadline);
        release.send(()).unwrap();
        wait_for(|| service.status().last_failure == Some(CaptureFailure::Excluded));
        assert_eq!(service.status().recovery, None);
    }

    #[test]
    fn permission_recheck_slows_down_when_the_check_and_capture_disagree() {
        let mut recovery = CaptureRecovery::default();
        let mut now = Instant::now();
        for delay in PERMISSION_RECHECK_DELAYS {
            recovery.observe(now, Err(CaptureFailure::Permission));
            assert!(recovery.checking_permission());
            assert!(!recovery.allows_request(now + delay - Duration::from_millis(1)));
            now += delay;
            assert!(recovery.allows_request(now));
            recovery.observe_permission_check(now, Ok(()));
            assert!(!recovery.checking_permission());
            assert!(recovery.allows_request(now));
        }
        recovery.observe(now, Err(CaptureFailure::Permission));
        assert_eq!(recovery.status(), Some(CaptureRecoveryStatus::Permission));
        assert!(!recovery.allows_request(now + Duration::from_secs(299)));
        assert!(recovery.allows_request(now + Duration::from_secs(300)));
    }

    #[test]
    fn checks_accessibility_again_in_half_a_minute_even_after_repeated_denials() {
        let mut recovery = CaptureRecovery::default();
        let mut now = Instant::now();
        recovery.observe(now, Err(CaptureFailure::AccessibilityPermission));
        for seconds in [5, 15, 30, 30, 30] {
            assert_eq!(recovery.status(), Some(CaptureRecoveryStatus::Accessibility));
            assert!(!recovery.allows_request(now + Duration::from_secs(seconds - 1)));
            now += Duration::from_secs(seconds);
            assert!(recovery.allows_request(now));
            recovery.observe_permission_check(now, Err(CaptureFailure::AccessibilityPermission));
        }
        recovery.observe_permission_check(now + Duration::from_secs(30), Ok(()));
        assert!(recovery.allows_request(now + Duration::from_secs(30)));
        assert_eq!(recovery.status(), None);
    }

    #[test]
    fn continues_retrying_at_the_max_delay_without_user_action() {
        let mut recover = CaptureRecovery::default();
        let mut now = Instant::now();
        for delay in [60, 120, 300, 600, 600] {
            assert!(recover.allows_request(now));
            recover.observe(now, Err(CaptureFailure::CaptureService));
            assert_eq!(recover.status(), Some(CaptureRecoveryStatus::Retrying));
            assert!(!recover.allows_request(now + Duration::from_secs(delay - 1)));
            now += Duration::from_secs(delay);
        }
        assert!(recover.allows_request(now));
        recover.observe(now, Err(CaptureFailure::Deadline));
        assert!(!recover.allows_request(now));
        recover.recheck_on_activation(now);
        assert!(recover.allows_request(now));
        recover.observe(now, Ok(()));
        assert_eq!(recover.status(), None);
    }

    #[test]
    fn successful_capture_resets_delay_and_missing_permission_pauses_requests() {
        let mut recover = CaptureRecovery::default();
        let start = Instant::now();
        recover.observe(start, Err(CaptureFailure::CaptureService));
        let resumed = start + Duration::from_secs(60);
        recover.observe(resumed, Err(CaptureFailure::Excluded));
        assert_eq!(recover.status(), Some(CaptureRecoveryStatus::Retrying));
        recover.observe(resumed, Ok(()));
        recover.observe(resumed, Err(CaptureFailure::CaptureService));
        let next = resumed + Duration::from_secs(60);
        assert!(recover.allows_request(next));
        recover.observe(next, Err(CaptureFailure::Permission));
        assert_eq!(recover.status(), Some(CaptureRecoveryStatus::Permission));
        assert!(!recover.allows_request(next));
    }
}
