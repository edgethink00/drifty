//! A tray selection freezes absolute bounds before showing the webview. A
//! pending selection can be read after a window is recreated and cannot write
//! activity until a separate, matching confirmation arrives from the main UI.
use std::sync::Mutex;

use chrono::{DateTime, Duration, Timelike, Utc};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use uuid::Uuid;

pub(crate) const EVENT: &str = "tray-open-recent-history";
const UNAVAILABLE: &str = "recent_history_unavailable";

pub(crate) mod alert;
#[cfg(not(drifty_screen_context_excluded))]
mod sync;

/// What a confirmed deletion did. An error means the result is unknown.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(drifty_screen_context_excluded, allow(dead_code))]
pub(crate) enum Outcome {
    Deleted,
    /// Nothing changed: exact deletion is not available here.
    Unsupported,
    /// Nothing changed: another synced computer needs a newer app first.
    DeviceUnsupported,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(drifty_screen_context_excluded, allow(dead_code))]
pub(crate) enum Received {
    Changed,
    Unchanged,
    Unsupported,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum Preset {
    LastTenMinutes,
    LastHour,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Selection {
    id: Uuid,
    #[serde(serialize_with = "wire_timestamp")]
    start: DateTime<Utc>,
    #[serde(serialize_with = "wire_timestamp")]
    end: DateTime<Utc>,
}

fn wire(value: &DateTime<Utc>) -> String {
    value.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

fn wire_timestamp<S: serde::Serializer>(
    value: &DateTime<Utc>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(&wire(value))
}

impl Selection {
    fn new(preset: Preset, selected: DateTime<Utc>) -> Self {
        let end = selected.with_nanosecond(0).expect("zero nanoseconds");
        let minutes = match preset {
            Preset::LastTenMinutes => 10,
            Preset::LastHour => 60,
        };
        Self {
            id: Uuid::new_v4(),
            start: end - Duration::minutes(minutes),
            end,
        }
    }
}

#[derive(Default)]
struct StateData {
    pending: Option<Selection>,
    applying: bool,
    /// The main webview has seen the pending selection and will ask about it.
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    read: bool,
}

impl StateData {
    /// The latest tray click wins. An unanswered confirmation can sit in a
    /// hidden window, and keeping it would show a range the user did not pick.
    fn select(&mut self, selection: Selection) {
        if !self.applying {
            self.pending = Some(selection);
            self.read = false;
        }
    }
}

#[derive(Default)]
pub(crate) struct RecentHistory(Mutex<StateData>);

pub(crate) fn open(app: &AppHandle, preset: Preset) {
    if let Some(state) = app.try_state::<RecentHistory>() {
        if let Ok(mut data) = state.0.lock() {
            data.select(Selection::new(preset, Utc::now()));
        }
    }
    #[cfg(not(target_os = "macos"))]
    crate::request_main_window(app);
    let _ = app.emit_to(crate::MAIN_WINDOW_LABEL, EVENT, ());
    // macOS asks in a system alert and leaves the window alone. Open it only
    // when the webview cannot ask, for example during onboarding.
    #[cfg(target_os = "macos")]
    {
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(1));
            let unread = app
                .state::<RecentHistory>()
                .0
                .lock()
                .is_ok_and(|data| data.pending.is_some() && !data.read);
            if unread {
                let main_app = app.clone();
                let _ = app.run_on_main_thread(move || crate::request_main_window(&main_app));
            }
        });
    }
}

fn main_window(window: &WebviewWindow) -> Result<(), &'static str> {
    (window.label() == crate::MAIN_WINDOW_LABEL)
        .then_some(())
        .ok_or(UNAVAILABLE)
}

#[tauri::command]
pub(crate) fn recent_history_selection(
    window: WebviewWindow,
    state: State<'_, RecentHistory>,
) -> Result<Option<Selection>, &'static str> {
    main_window(&window)?;
    let mut data = state.0.lock().map_err(|_| UNAVAILABLE)?;
    data.read = true;
    Ok(data.pending.clone())
}

#[tauri::command]
pub(crate) fn dismiss_recent_history_selection(
    window: WebviewWindow,
    state: State<'_, RecentHistory>,
    id: Uuid,
) -> Result<(), &'static str> {
    main_window(&window)?;
    #[cfg(target_os = "macos")]
    alert::close(window.app_handle(), id);
    let mut data = state.0.lock().map_err(|_| UNAVAILABLE)?;
    if data
        .pending
        .as_ref()
        .is_some_and(|selection| selection.id == id)
    {
        data.pending = None;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn confirm_recent_history_selection(
    window: WebviewWindow,
    id: Uuid,
    sync: Option<serde_json::Value>,
) -> Result<Outcome, &'static str> {
    main_window(&window)?;
    #[cfg(drifty_screen_context_excluded)]
    {
        // Screen history from another build cannot be cut here, so refuse.
        let _ = (id, sync);
        Ok(Outcome::Unsupported)
    }
    #[cfg(not(drifty_screen_context_excluded))]
    {
        let app = window.app_handle().clone();
        tauri::async_runtime::spawn_blocking(move || {
            let state = app.state::<RecentHistory>();
            let selection = {
                let mut data = state.0.lock().map_err(|_| UNAVAILABLE)?;
                if data.applying
                    || !data
                        .pending
                        .as_ref()
                        .is_some_and(|selection| selection.id == id)
                {
                    return Err(UNAVAILABLE);
                }
                data.applying = true;
                // Consume even a failed attempt. Durability belongs to the receipt.
                data.pending.take().ok_or(UNAVAILABLE)?
            };
            let result = match sync {
                Some(request) => sync::delete(&app, request, selection),
                None => {
                    let account = app.state::<crate::commands::ScreenContextAccount>();
                    account
                        .runtime
                        .delete_bounded_history_local(
                            &app,
                            selection.id,
                            selection.start.timestamp_millis(),
                            selection.end.timestamp_millis(),
                        )
                        .map(|_| Outcome::Deleted)
                        .map_err(|_| UNAVAILABLE)
                }
            };
            state.0.lock().map_err(|_| UNAVAILABLE)?.applying = false;
            result
        })
        .await
        .map_err(|_| UNAVAILABLE)?
    }
}

/// Called by each sync cycle. A build that cannot cut screen history never
/// asks, so the server does not count this computer as able to apply cuts.
#[tauri::command]
pub(crate) async fn receive_recent_history_cuts(
    window: WebviewWindow,
    sync: serde_json::Value,
) -> Result<Received, &'static str> {
    main_window(&window)?;
    #[cfg(drifty_screen_context_excluded)]
    {
        let _ = sync;
        Ok(Received::Unsupported)
    }
    #[cfg(not(drifty_screen_context_excluded))]
    {
        let app = window.app_handle().clone();
        tauri::async_runtime::spawn_blocking(move || sync::receive(&app, sync))
            .await
            .map_err(|_| UNAVAILABLE)?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tray_selection_uses_exact_seconds_and_elapsed_minutes_across_midnight() {
        let click = "2026-12-26T00:03:14.987Z".parse::<DateTime<Utc>>().unwrap();
        let ten = Selection::new(Preset::LastTenMinutes, click);
        let hour = Selection::new(Preset::LastHour, click);
        assert_eq!(ten.end.to_rfc3339(), "2026-12-26T00:03:14+00:00");
        assert_eq!(ten.start.to_rfc3339(), "2026-12-25T23:53:14+00:00");
        assert_eq!(hour.start.to_rfc3339(), "2026-12-25T23:03:14+00:00");
        assert_eq!(ten.end, hour.end);
        assert_ne!(ten.id, hour.id);
    }

    #[test]
    fn latest_tray_click_replaces_an_unanswered_selection_but_not_a_running_delete() {
        let click = "2026-12-26T00:03:14Z".parse::<DateTime<Utc>>().unwrap();
        let mut data = StateData::default();
        data.select(Selection::new(Preset::LastTenMinutes, click));
        let hour = Selection::new(Preset::LastHour, click);
        let hour_id = hour.id;
        data.select(hour);
        assert_eq!(
            data.pending.as_ref().map(|pending| pending.id),
            Some(hour_id)
        );

        data.applying = true;
        data.pending = None;
        data.select(Selection::new(Preset::LastTenMinutes, click));
        assert!(data.pending.is_none());
    }
}
