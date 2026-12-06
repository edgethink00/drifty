use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, Manager, ResourceId, Webview};
use tauri_plugin_updater::Update;

struct PreparedUpdate {
    update: Update,
    bytes: Vec<u8>,
}

#[derive(Default)]
pub(crate) struct MacosUpdateState {
    prepared: Mutex<Option<PreparedUpdate>>,
    installing: AtomicBool,
}

struct InstallGuard<'a>(&'a AtomicBool);

impl Drop for InstallGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

impl MacosUpdateState {
    fn begin_install(&self) -> Result<InstallGuard<'_>, String> {
        self.installing
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "A macOS update is already installing.".to_string())?;
        Ok(InstallGuard(&self.installing))
    }
}

#[derive(Clone, Serialize)]
#[serde(tag = "event", content = "data")]
pub(crate) enum DownloadEvent {
    #[serde(rename_all = "camelCase")]
    Started {
        content_length: Option<u64>,
    },
    #[serde(rename_all = "camelCase")]
    Progress {
        chunk_length: usize,
    },
    Finished,
}

#[tauri::command]
pub(crate) async fn macos_download_stable_update(
    webview: Webview,
    update_rid: ResourceId,
    on_event: Channel<DownloadEvent>,
) -> Result<(), String> {
    let update = webview
        .resources_table()
        .get::<Update>(update_rid)
        .map_err(|error| error.to_string())?;
    let update = (*update).clone();
    let mut started = false;
    let bytes = update
        .download(
            |chunk_length, content_length| {
                if !started {
                    started = true;
                    let _ = on_event.send(DownloadEvent::Started { content_length });
                }
                let _ = on_event.send(DownloadEvent::Progress { chunk_length });
            },
            || {
                let _ = on_event.send(DownloadEvent::Finished);
            },
        )
        .await
        .map_err(|error| error.to_string())?;

    let state = webview.state::<MacosUpdateState>();
    let mut prepared = state.prepared.lock().map_err(|error| error.to_string())?;
    *prepared = Some(PreparedUpdate { update, bytes });
    Ok(())
}

#[tauri::command]
pub(crate) async fn macos_install_prepared_stable_update(
    app: AppHandle,
    expected_version: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<MacosUpdateState>();
        let _install = state.begin_install()?;
        let prepared = {
            let mut slot = state.prepared.lock().map_err(|error| error.to_string())?;
            if slot.as_ref().map(|entry| entry.update.version.as_str())
                != Some(expected_version.as_str())
            {
                return Err("The prepared macOS update is missing or has changed.".into());
            }
            slot.take().expect("prepared version checked above")
        };
        install_prepared(&app, prepared.update, prepared.bytes, true)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) fn macos_clear_prepared_stable_update(app: AppHandle) {
    if let Ok(mut prepared) = app.state::<MacosUpdateState>().prepared.lock() {
        *prepared = None;
    }
}

pub(crate) async fn install(app: AppHandle, update: Update, bytes: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<MacosUpdateState>();
        let _install = state.begin_install()?;
        install_prepared(&app, update, bytes, true)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn install_prepared(
    app: &AppHandle,
    update: Update,
    bytes: Vec<u8>,
    resume_on_error: bool,
) -> Result<(), String> {
    // Download already verified the package. The updater checks again before
    // extracting or replacing the bundle, and restores the previous app on
    // replacement failure. The tracker gate reopens if install fails.
    let mut replacing = false;
    let result = crate::tracker::replace_tracker_bundle(app, || {
        replacing = true;
        update.install(bytes).map_err(|error| error.to_string())
    });
    if replacing && result.is_err() && resume_on_error {
        crate::tracker_recovery::recover_after_failed_update(app);
    }
    result
}

pub(crate) fn installation_in_progress(app: &AppHandle) -> bool {
    app.state::<MacosUpdateState>()
        .installing
        .load(Ordering::Acquire)
}

pub(crate) fn quit(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<MacosUpdateState>();
        let Ok(install) = state.begin_install() else {
            return;
        };
        let prepared = state.prepared.lock().ok().and_then(|mut slot| slot.take());
        if let Some(prepared) = prepared {
            if let Err(error) = install_prepared(&app, prepared.update, prepared.bytes, false) {
                eprintln!("[update] Could not install a prepared update on quit: {error}");
            }
        }
        drop(install);
        app.exit(0);
    });
}
