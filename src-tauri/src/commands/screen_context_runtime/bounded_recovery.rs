//! Durable native fence for bounded tracker/screen recovery. A pending or
//! malformed marker never authorizes a read or capture. No legacy purge marker
//! is used: that marker tells the screen store to discard an entire profile.
use crate::commands::screen_context_runtime::UNAVAILABLE;
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    io::Write,
    path::{Path, PathBuf},
};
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
    // Only the future native orchestrator may call these while holding the
    // device maintenance fence and after detaching active readers/capture.
    // A partial write intentionally remains a fail-closed recovery signal.
    #[allow(dead_code)]
    pub(super) fn persist(&self, path: &Path) -> io::Result<()> {
        if !self.valid() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let payload = serde_json::to_vec(self).map_err(io::Error::other)?;
        let mut options = fs::OpenOptions::new();
        options.create_new(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(path)?;
        file.write_all(&payload)?;
        file.sync_all()?;
        sync_parent(path)
    }

    #[allow(dead_code)]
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

    /// After matching and acknowledging committed work on the tracker and ALL
    /// screen profiles, release the gate. A different intent is never cleared.
    #[allow(dead_code)]
    pub(super) fn clear_if_current(&self, path: &Path) -> io::Result<()> {
        if Self::read(path)? != *self {
            return Err(io::ErrorKind::InvalidData.into());
        }
        fs::remove_file(path)?;
        sync_parent(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
