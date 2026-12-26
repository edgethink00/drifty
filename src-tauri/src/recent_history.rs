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

#[cfg(all(feature = "bounded-history-qa", not(drifty_screen_context_excluded)))]
mod qa;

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

fn wire_timestamp<S: serde::Serializer>(
    value: &DateTime<Utc>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(&value.to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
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
}

impl StateData {
    /// The latest tray click wins. An unanswered confirmation can sit in a
    /// hidden window, and keeping it would show a range the user did not pick.
    fn select(&mut self, selection: Selection) {
        if !self.applying {
            self.pending = Some(selection);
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
    crate::request_main_window(app);
    let _ = app.emit_to(crate::MAIN_WINDOW_LABEL, EVENT, ());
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
    Ok(state.0.lock().map_err(|_| UNAVAILABLE)?.pending.clone())
}

#[tauri::command]
pub(crate) fn dismiss_recent_history_selection(
    window: WebviewWindow,
    state: State<'_, RecentHistory>,
    id: Uuid,
) -> Result<(), &'static str> {
    main_window(&window)?;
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
    qa_transport: Option<serde_json::Value>,
) -> Result<(), &'static str> {
    main_window(&window)?;
    #[cfg(drifty_screen_context_excluded)]
    {
        let _ = (id, qa_transport);
        Err(UNAVAILABLE)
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
            let result = match qa_transport {
                Some(request) => run_qa_transport(&app, request, Some(selection)).map(|_| ()),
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

fn run_qa_transport(
    app: &AppHandle,
    request: serde_json::Value,
    selection: Option<Selection>,
) -> Result<bool, &'static str> {
    #[cfg(all(feature = "bounded-history-qa", not(drifty_screen_context_excluded)))]
    {
        qa::run(app, request, selection)
    }
    #[cfg(not(all(feature = "bounded-history-qa", not(drifty_screen_context_excluded))))]
    {
        let _ = (app, request, selection);
        Err(UNAVAILABLE)
    }
}

#[tauri::command]
pub(crate) async fn replay_recent_history_qa(
    window: WebviewWindow,
    request: serde_json::Value,
) -> Result<bool, &'static str> {
    main_window(&window)?;
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || run_qa_transport(&app, request, None))
        .await
        .map_err(|_| UNAVAILABLE)?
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
