//! Remembers the main window's size, position and zoom across launches.
//!
//! Drifty opens at its calibrated default (1209 wide) the first time. After
//! that, macOS users get the frame they last left the window in, the way most
//! Mac apps behave. The frame is stored in logical points, the coordinate space
//! macOS uses for every display, so mixed-scale display setups stay consistent.
//! A frame that no longer lands on any display (an unplugged monitor) falls
//! back to the default; one that only partly fits is pulled inside the display
//! that shows most of it and shrunk if it is now larger than that display.
//!
//! Frames are not saved while the compact onboarding card owns the window, while
//! it is hidden, minimized or full screen, so a temporary presentation never
//! becomes the remembered size.

// Only macOS restores frames today; the shared geometry stays testable everywhere.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use serde::{Deserialize, Serialize};

pub(crate) const FRAME_FILE_NAME: &str = "main-window-frame.json";
const FRAME_FILE_VERSION: u32 = 1;
/// A dimension outside this range is a corrupt or foreign value, not a window.
const MAX_LOGICAL_EXTENT: f64 = 20_000.0;
/// How long the window must stay still before a move or resize is written.
#[cfg(target_os = "macos")]
const SAVE_DEBOUNCE: std::time::Duration = std::time::Duration::from_millis(400);

static ONBOARDING_CARD_ACTIVE: AtomicBool = AtomicBool::new(false);
static SAVE_GENERATION: AtomicU64 = AtomicU64::new(0);

/// Set while the compact onboarding card shrinks the window to its own size.
pub(crate) fn set_onboarding_card_active(active: bool) {
    ONBOARDING_CARD_ACTIVE.store(active, Ordering::SeqCst);
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct SavedFrame {
    pub version: u32,
    /// Outer top-left corner, in logical points.
    pub x: f64,
    pub y: f64,
    /// Inner (content) size, in logical points.
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub maximized: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    fn intersection_area(&self, other: &Rect) -> f64 {
        let width = (self.x + self.width).min(other.x + other.width) - self.x.max(other.x);
        let height = (self.y + self.height).min(other.y + other.height) - self.y.max(other.y);
        if width > 0.0 && height > 0.0 {
            width * height
        } else {
            0.0
        }
    }
}

pub(crate) fn parse_saved_frame(contents: &str) -> Option<SavedFrame> {
    let frame: SavedFrame = serde_json::from_str(contents).ok()?;
    let plausible = |value: f64| value.is_finite() && value.abs() <= MAX_LOGICAL_EXTENT;
    let valid = frame.version == FRAME_FILE_VERSION
        && plausible(frame.x)
        && plausible(frame.y)
        && plausible(frame.width)
        && plausible(frame.height)
        && frame.width >= 1.0
        && frame.height >= 1.0;
    valid.then_some(frame)
}

/// Where a remembered frame should open on the displays available now.
///
/// `frame_extra` is the outer frame's extra size over the content (zero for
/// Drifty's overlay title bar, but measured rather than assumed). Returns the
/// outer origin and inner size to apply, or `None` when no display shows any
/// part of the remembered frame.
pub(crate) fn resolve_restored_frame(
    saved: &SavedFrame,
    frame_extra: (f64, f64),
    work_areas: &[Rect],
    minimum_inner: (f64, f64),
) -> Option<Rect> {
    let outer = Rect {
        x: saved.x,
        y: saved.y,
        width: saved.width + frame_extra.0,
        height: saved.height + frame_extra.1,
    };
    let area = work_areas
        .iter()
        .filter(|area| area.width > 0.0 && area.height > 0.0)
        .map(|area| (outer.intersection_area(area), area))
        .filter(|(overlap, _)| *overlap > 0.0)
        .max_by(|left, right| left.0.total_cmp(&right.0))
        .map(|(_, area)| *area)?;

    let max_inner_width = (area.width - frame_extra.0).max(1.0);
    let max_inner_height = (area.height - frame_extra.1).max(1.0);
    let width = saved
        .width
        .max(minimum_inner.0.min(max_inner_width))
        .min(max_inner_width);
    let height = saved
        .height
        .max(minimum_inner.1.min(max_inner_height))
        .min(max_inner_height);
    let outer_width = width + frame_extra.0;
    let outer_height = height + frame_extra.1;
    let x = saved.x.clamp(area.x, area.x + area.width - outer_width);
    let y = saved.y.clamp(area.y, area.y + area.height - outer_height);
    Some(Rect {
        x,
        y,
        width,
        height,
    })
}

#[cfg(target_os = "macos")]
mod native {
    use std::path::PathBuf;
    use std::sync::atomic::Ordering;

    use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewWindow};

    use super::{
        parse_saved_frame, resolve_restored_frame, Rect, SavedFrame, FRAME_FILE_NAME,
        FRAME_FILE_VERSION, ONBOARDING_CARD_ACTIVE, SAVE_DEBOUNCE, SAVE_GENERATION,
    };
    use crate::MAIN_WINDOW_LABEL;

    fn frame_path(app: &AppHandle) -> Option<PathBuf> {
        app.path()
            .app_local_data_dir()
            .ok()
            .map(|directory| directory.join(FRAME_FILE_NAME))
    }

    fn read_saved(app: &AppHandle) -> Option<SavedFrame> {
        let contents = std::fs::read_to_string(frame_path(app)?).ok()?;
        parse_saved_frame(&contents)
    }

    fn write_saved(app: &AppHandle, frame: &SavedFrame) -> Result<(), String> {
        let path = frame_path(app).ok_or("no app data directory")?;
        if let Some(directory) = path.parent() {
            std::fs::create_dir_all(directory).map_err(|error| error.to_string())?;
        }
        let contents = serde_json::to_string(frame).map_err(|error| error.to_string())?;
        let temporary = path.with_extension("json.tmp");
        std::fs::write(&temporary, contents).map_err(|error| error.to_string())?;
        std::fs::rename(&temporary, &path).map_err(|error| error.to_string())
    }

    fn frame_extra(window: &WebviewWindow, scale: f64) -> Result<(f64, f64), String> {
        let inner = window
            .inner_size()
            .map_err(|error| error.to_string())?
            .to_logical::<f64>(scale);
        let outer = window
            .outer_size()
            .map_err(|error| error.to_string())?
            .to_logical::<f64>(scale);
        Ok((
            (outer.width - inner.width).max(0.0),
            (outer.height - inner.height).max(0.0),
        ))
    }

    /// Apply the remembered frame before the window is revealed. Returns
    /// `false` when there is nothing usable to restore, so the caller can use
    /// the calibrated default instead.
    pub(crate) fn restore(
        app: &AppHandle,
        window: &WebviewWindow,
        minimum_inner: (f64, f64),
    ) -> Result<bool, String> {
        let Some(saved) = read_saved(app) else {
            return Ok(false);
        };
        let scale = window.scale_factor().map_err(|error| error.to_string())?;
        let extra = frame_extra(window, scale)?;
        let work_areas: Vec<Rect> = window
            .available_monitors()
            .map_err(|error| error.to_string())?
            .iter()
            .map(|monitor| {
                let factor = monitor.scale_factor();
                let area = monitor.work_area();
                let position = area.position.to_logical::<f64>(factor);
                let size = area.size.to_logical::<f64>(factor);
                Rect {
                    x: position.x,
                    y: position.y,
                    width: size.width,
                    height: size.height,
                }
            })
            .collect();
        let Some(target) = resolve_restored_frame(&saved, extra, &work_areas, minimum_inner) else {
            return Ok(false);
        };
        window
            .set_size(LogicalSize::new(target.width, target.height))
            .map_err(|error| error.to_string())?;
        window
            .set_position(LogicalPosition::new(target.x, target.y))
            .map_err(|error| error.to_string())?;
        if saved.maximized {
            window.maximize().map_err(|error| error.to_string())?;
        }
        Ok(true)
    }

    /// Write the current frame now, unless the window is in a state that must
    /// not become the remembered size.
    pub(crate) fn save_now(app: &AppHandle) {
        if let Err(error) = try_save(app) {
            eprintln!("could not remember the main window frame: {error}");
        }
    }

    fn try_save(app: &AppHandle) -> Result<(), String> {
        let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
            return Ok(());
        };
        let skip = ONBOARDING_CARD_ACTIVE.load(Ordering::SeqCst)
            || !window.is_visible().map_err(|error| error.to_string())?
            || !window.is_resizable().map_err(|error| error.to_string())?
            || window.is_minimized().map_err(|error| error.to_string())?
            || window.is_fullscreen().map_err(|error| error.to_string())?;
        if skip {
            return Ok(());
        }
        let maximized = window.is_maximized().map_err(|error| error.to_string())?;
        if maximized {
            // Keep the frame the window returns to when un-zoomed; only note the zoom.
            if let Some(previous) = read_saved(app) {
                if !previous.maximized {
                    return write_saved(
                        app,
                        &SavedFrame {
                            maximized: true,
                            ..previous
                        },
                    );
                }
                return Ok(());
            }
        }
        let scale = window.scale_factor().map_err(|error| error.to_string())?;
        let position = window
            .outer_position()
            .map_err(|error| error.to_string())?
            .to_logical::<f64>(scale);
        let size = window
            .inner_size()
            .map_err(|error| error.to_string())?
            .to_logical::<f64>(scale);
        write_saved(
            app,
            &SavedFrame {
                version: FRAME_FILE_VERSION,
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
                maximized,
            },
        )
    }

    /// A move or resize: write once the window has stayed still briefly.
    pub(crate) fn schedule_save(app: &AppHandle) {
        let generation = SAVE_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(SAVE_DEBOUNCE);
            if SAVE_GENERATION.load(Ordering::SeqCst) == generation {
                save_now(&app);
            }
        });
    }
}

#[cfg(target_os = "macos")]
pub(crate) use native::{restore, save_now, schedule_save};

#[cfg(test)]
mod tests {
    use super::*;

    const AIR_15: Rect = Rect {
        x: 0.0,
        y: 34.0,
        width: 1710.0,
        height: 1073.0,
    };
    const MONITOR_RIGHT: Rect = Rect {
        x: 1710.0,
        y: 25.0,
        width: 1920.0,
        height: 1055.0,
    };
    const MINIMUM: (f64, f64) = (1080.0, 680.0);

    fn saved(x: f64, y: f64, width: f64, height: f64) -> SavedFrame {
        SavedFrame {
            version: FRAME_FILE_VERSION,
            x,
            y,
            width,
            height,
            maximized: false,
        }
    }

    #[test]
    fn reopens_a_frame_that_still_fits_where_it_was_left() {
        let frame = saved(291.0, 133.0, 1402.0, 912.0);
        assert_eq!(
            resolve_restored_frame(&frame, (0.0, 0.0), &[AIR_15], MINIMUM),
            Some(Rect {
                x: 291.0,
                y: 133.0,
                width: 1402.0,
                height: 912.0
            })
        );
    }

    #[test]
    fn pulls_a_frame_that_hangs_off_the_display_back_inside() {
        let frame = saved(600.0, 500.0, 1300.0, 850.0);
        assert_eq!(
            resolve_restored_frame(&frame, (0.0, 0.0), &[AIR_15], MINIMUM),
            Some(Rect {
                x: 410.0,
                y: 257.0,
                width: 1300.0,
                height: 850.0
            })
        );
    }

    #[test]
    fn shrinks_a_frame_left_on_a_larger_display_to_the_one_it_lands_on() {
        let frame = saved(0.0, 34.0, 2400.0, 1300.0);
        assert_eq!(
            resolve_restored_frame(&frame, (0.0, 0.0), &[AIR_15], MINIMUM),
            Some(Rect {
                x: 0.0,
                y: 34.0,
                width: 1710.0,
                height: 1073.0
            })
        );
    }

    #[test]
    fn opens_on_the_display_that_shows_most_of_the_frame() {
        let frame = saved(1500.0, 200.0, 1209.0, 809.0);
        let restored =
            resolve_restored_frame(&frame, (0.0, 0.0), &[AIR_15, MONITOR_RIGHT], MINIMUM).unwrap();
        assert_eq!((restored.x, restored.y), (1710.0, 200.0));
    }

    #[test]
    fn falls_back_to_the_default_when_the_display_it_was_on_is_gone() {
        let frame = saved(2000.0, 200.0, 1209.0, 809.0);
        assert_eq!(
            resolve_restored_frame(&frame, (0.0, 0.0), &[AIR_15], MINIMUM),
            None
        );
    }

    #[test]
    fn keeps_the_minimum_size_and_counts_the_outer_frame() {
        let frame = saved(100.0, 100.0, 500.0, 300.0);
        assert_eq!(
            resolve_restored_frame(&frame, (0.0, 28.0), &[AIR_15], MINIMUM),
            Some(Rect {
                x: 100.0,
                y: 100.0,
                width: 1080.0,
                height: 680.0
            })
        );
    }

    #[test]
    fn reads_only_its_own_well_formed_frames() {
        let written = serde_json::to_string(&saved(291.0, 133.0, 1209.0, 809.0)).unwrap();
        assert_eq!(
            parse_saved_frame(&written),
            Some(saved(291.0, 133.0, 1209.0, 809.0))
        );
        assert_eq!(
            parse_saved_frame("{\"version\":2,\"x\":0,\"y\":0,\"width\":1209,\"height\":809}"),
            None
        );
        assert_eq!(
            parse_saved_frame("{\"version\":1,\"x\":0,\"y\":0,\"width\":0,\"height\":809}"),
            None
        );
        assert_eq!(
            parse_saved_frame("{\"version\":1,\"x\":1e9,\"y\":0,\"width\":1209,\"height\":809}"),
            None
        );
        assert_eq!(parse_saved_frame("not json"), None);
    }
}
