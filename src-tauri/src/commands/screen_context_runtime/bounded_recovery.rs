//! Durable native fence for bounded tracker/screen recovery. A pending or
//! malformed marker never authorizes a read or capture. No legacy purge marker
//! is used: that marker tells the screen store to discard an entire profile.
use super::NativeProfileKeys;
use super::{RuntimeState, ScreenContextRuntime, UNAVAILABLE};
use crate::tracker::{
    mutation::{BoundedScreenOperation, BoundedScreenReceipt, BoundedScreenState},
    TrackerController,
};
use drifty_screen_context_core::store::InactiveProfileMaintenance;
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::Emitter;
use tauri::{AppHandle, Manager};
use uuid::Uuid;

const FILE: &str = "bounded-history-recovery-v1.json";
const PENDING: &str = "screen_context_bounded_history_recovery_pending";
const MAX_UNIX_MS: i64 = 253_402_300_799_999;

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Intent {
    request_uid: Uuid,
    start_ms: i64,
    end_ms: i64,
}

impl Intent {
    fn valid(&self) -> bool {
        !self.request_uid.is_nil()
            && self.start_ms >= 0
            && self.end_ms <= MAX_UNIX_MS
            && self.start_ms % 1000 == 0
            && self.end_ms % 1000 == 0
            && matches!(
                self.end_ms.checked_sub(self.start_ms),
                Some(600_000 | 3_600_000)
            )
    }
}

fn marker(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| UNAVAILABLE.to_owned())?
        .join(FILE))
}

fn marker_exists(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
        Ok(_) => Ok(true), // Includes malformed entries, directories and symlinks.
    }
}

fn admit(path: &Path) -> Result<(), String> {
    if marker_exists(path).map_err(|_| UNAVAILABLE.to_owned())? {
        return Err(PENDING.to_owned());
    }
    Ok(())
}

pub(super) fn require_clear(app: &AppHandle) -> Result<(), String> {
    admit(&marker(app)?)
}

fn sync_parent(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    fs::File::open(path.parent().ok_or(io::ErrorKind::InvalidInput)?)?.sync_all()?;
    let _ = path;
    Ok(())
}

impl Intent {
    // Publish a fully written intent while holding the device maintenance
    // fence. Never replace an existing active marker.
    pub(super) fn persist(&self, path: &Path) -> io::Result<()> {
        if !self.valid() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let payload = serde_json::to_vec(self).map_err(io::Error::other)?;
        let mut file =
            tempfile::NamedTempFile::new_in(path.parent().ok_or(io::ErrorKind::InvalidInput)?)?;
        file.write_all(&payload)?;
        file.as_file().sync_all()?;
        file.persist_noclobber(path).map_err(|error| error.error)?;
        sync_parent(path)
    }

    pub(super) fn read(path: &Path) -> io::Result<Self> {
        let meta = fs::symlink_metadata(path)?;
        if !meta.is_file() || meta.len() > 512 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 {
                return Err(io::ErrorKind::InvalidData.into());
            }
        }
        let intent: Self = serde_json::from_slice(&fs::read(path)?).map_err(io::Error::other)?;
        if !intent.valid() {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok(intent)
    }

    /// Called only after matching a durable cancellation or acknowledging
    /// tracker and screen work. Never clear a different intent.
    pub(super) fn clear_if_current(&self, path: &Path) -> io::Result<()> {
        if Self::read(path)? != *self {
            return Err(io::ErrorKind::InvalidData.into());
        }
        fs::remove_file(path)?;
        sync_parent(path)
    }
}

fn finish(
    receipt: BoundedScreenReceipt,
    cleanup: impl FnOnce(BoundedScreenReceipt) -> Result<(), String>,
    acknowledge: impl FnOnce() -> Result<BoundedScreenReceipt, String>,
    clear: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    match receipt.state {
        BoundedScreenState::Absent | BoundedScreenState::Prepared => return Err(PENDING.to_owned()),
        BoundedScreenState::Committed => {
            cleanup(receipt)?;
            if acknowledge()?.state != BoundedScreenState::Acknowledged {
                return Err(PENDING.to_owned());
            }
        }
        // Native only acknowledges once screen and memory maintenance finish.
        // This branch resolves a lost acknowledgement response.
        BoundedScreenState::Acknowledged | BoundedScreenState::Cancelled => {}
    }
    clear()
}

impl ScreenContextRuntime {
    pub(super) fn recover_bounded_history(
        &self,
        app: &AppHandle,
        state: &mut RuntimeState,
    ) -> Result<(), String> {
        self.run_bounded_history(app, state, None)
    }

    /// Native only; there is no renderer or tray entry point until both local
    /// and cloud paths can guarantee the same window. The runtime lock also
    /// serializes this with existing profile replacement and legacy deletion.
    #[allow(dead_code)]
    pub(super) fn delete_bounded_history_local(
        &self,
        app: &AppHandle,
        uid: Uuid,
        start_ms: i64,
        end_ms: i64,
    ) -> Result<(), String> {
        let mut state = self.state.lock().map_err(|_| UNAVAILABLE.to_owned())?;
        self.run_bounded_history(
            app,
            &mut state,
            Some(Intent {
                request_uid: uid,
                start_ms,
                end_ms,
            }),
        )
    }

    fn run_bounded_history(
        &self,
        app: &AppHandle,
        state: &mut RuntimeState,
        new: Option<Intent>,
    ) -> Result<(), String> {
        let path = marker(app)?;
        let was_pending = marker_exists(&path).map_err(|_| UNAVAILABLE.to_owned())?;
        if !was_pending && new.is_none() {
            return Ok(());
        }
        if was_pending && new.is_some() {
            return Err(PENDING.to_owned());
        }
        let starting = new.is_some();
        let intent = match new {
            Some(intent) if intent.valid() => intent,
            Some(_) => return Err(UNAVAILABLE.to_owned()),
            None => Intent::read(&path).map_err(|_| PENDING.to_owned())?,
        };
        self.forget_visibility_now();
        self.invalidate_now();
        let _ = app.emit_to("main", "screen-context-invalidated", ());
        if let Some(service) = self.service.get() {
            service.replace_store(None).map_err(super::error_code)?;
        }
        state.opened = false;
        state.last_request = None;
        let tracker = app.state::<TrackerController>();
        let request = |op| {
            tracker
                .bounded_screen_recovery(
                    app,
                    op,
                    intent.request_uid,
                    intent.start_ms,
                    intent.end_ms,
                )
                .map_err(|_| PENDING.to_owned())
        };
        let receipt = if starting {
            super::memory::deletions::preflight_bounded(app)?;
            super::memory::bounded_memory_cleanup(
                self,
                app,
                (intent.start_ms, intent.end_ms),
                false,
            )?;
            if request(BoundedScreenOperation::Prepare)?.state != BoundedScreenState::Prepared {
                return Err(PENDING.to_owned());
            }
            intent.persist(&path).map_err(|_| PENDING.to_owned())?;
            let committed = request(BoundedScreenOperation::Commit)?;
            if committed.state != BoundedScreenState::Committed {
                return Err(PENDING.to_owned());
            }
            committed
        } else {
            let inspected = request(BoundedScreenOperation::Inspect)?;
            if inspected.state == BoundedScreenState::Prepared {
                request(BoundedScreenOperation::Cancel)?
            } else {
                inspected
            }
        };
        finish(
            receipt,
            |receipt| {
                let root = path.with_file_name("screen-evidence-v1");
                let owner = match state.retention.take_for_activity_deletion() {
                    Some(owner) => Some(owner),
                    None => InactiveProfileMaintenance::open_existing(&root)
                        .map_err(super::error_code)?,
                };
                if let Some(owner) = owner {
                    let mut keys = NativeProfileKeys::new(&app.config().identifier)
                        .map_err(super::error_code)?;
                    let report = owner
                        .apply_committed_bounded_history(
                            intent.start_ms,
                            intent.end_ms,
                            &receipt.links,
                            &mut keys,
                            super::unix_millis().map_err(super::error_code)?,
                        )
                        .map_err(super::error_code)?;
                    if report.unavailable_profiles != 0 || report.pending_files != 0 {
                        return Err(PENDING.to_owned());
                    }
                }
                super::memory::bounded_memory_cleanup(
                    self,
                    app,
                    (intent.start_ms, intent.end_ms),
                    true,
                )
            },
            || request(BoundedScreenOperation::Acknowledge),
            || {
                intent
                    .clear_if_current(&path)
                    .map_err(|_| PENDING.to_owned())
            },
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovery_never_acks_failed_cleanup_or_clears_on_an_ambiguous_reply() {
        fn receipt(state: BoundedScreenState) -> BoundedScreenReceipt {
            BoundedScreenReceipt {
                state,
                links: vec![],
            }
        }
        assert!(finish(
            receipt(BoundedScreenState::Absent),
            |_| panic!("no commit"),
            || panic!("no ack"),
            || panic!("must stay closed")
        )
        .is_err());
        assert!(finish(
            receipt(BoundedScreenState::Cancelled),
            |_| panic!("cancelled work did not delete"),
            || panic!("cancelled work has nothing to ack"),
            || Ok(())
        )
        .is_ok());
        assert!(finish(
            receipt(BoundedScreenState::Committed),
            |_| Err("missing profile key".into()),
            || panic!("no ack"),
            || panic!("must stay closed")
        )
        .is_err());
        assert!(finish(
            receipt(BoundedScreenState::Committed),
            |_| Ok(()),
            || Err("lost ack reply".into()),
            || panic!("must stay closed")
        )
        .is_err());
        assert!(finish(
            receipt(BoundedScreenState::Acknowledged),
            |_| panic!("already cleaned"),
            || panic!("already acked"),
            || Ok(())
        )
        .is_ok());
    }

    #[test]
    fn a_reopened_runtime_cannot_admit_screens_until_the_same_intent_completes() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(FILE);
        let intent = Intent {
            request_uid: Uuid::new_v4(),
            start_ms: 1_000,
            end_ms: 601_000,
        };
        assert!(admit(&path).is_ok());
        intent.persist(&path).unwrap();
        assert_eq!(admit(&path).unwrap_err(), PENDING);
        let reopened = Intent::read(&path).unwrap();
        assert_eq!(reopened, intent);
        let unrelated = Intent {
            request_uid: Uuid::new_v4(),
            ..intent
        };
        assert!(unrelated.clear_if_current(&path).is_err());
        assert!(unrelated.persist(&path).is_err());
        assert_eq!(admit(&path).unwrap_err(), PENDING);
        reopened.clear_if_current(&path).unwrap();
        assert!(admit(&path).is_ok());
    }

    #[test]
    fn interrupted_or_invalid_marker_never_grants_access_or_purge_authority() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(FILE);
        fs::write(&path, br#"{"requestUid":"#).unwrap();
        assert_eq!(admit(&path).unwrap_err(), PENDING);
        assert!(Intent::read(&path).is_err());
        let invalid = Intent {
            request_uid: Uuid::new_v4(),
            start_ms: 1_000,
            end_ms: 11_000,
        };
        assert!(invalid.clear_if_current(&path).is_err());
        assert!(path.exists());
    }
}
