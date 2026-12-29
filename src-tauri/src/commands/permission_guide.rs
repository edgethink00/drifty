//! Drag-to-grant guide beside System Settings (macOS).
//!
//! Packaged Mac builds carry `permission-guide/drifty-permission-guide`, a
//! small helper built from the vendored PermissionFlow package in
//! `src-tauri/native/permission-guide`. When Drifty asks for Accessibility
//! and does not have it yet, the helper opens the privacy pane and shows a
//! floating panel next to the System Settings window with Drifty's app icon,
//! which the person drags into the list. Without the helper (development
//! builds, Windows) or outside an installed app bundle, callers keep their
//! plain System Settings path.
//!
//! Accessibility and Screen Recording use it. On clean macOS 14 and 26 guests
//! (2026-10-29), Drifty's own trust check had already listed it under
//! Accessibility switched off, and dropping Drifty onto the list asked for an
//! administrator and switched that row on. Screen Recording followed on
//! 2026-11-02: on a macOS 27 Mac, Drifty's screen-capture request did not add
//! it to that list at all, so the person had nothing to switch on without the
//! panel. Full Disk Access opens plainly until a drop is checked on its page.
//!
//! macOS 27.3 replaced the Accessibility drop target with an app picker, a
//! scope choice and warnings. There a second helper, `drifty-permission-bubble`
//! (`src-tauri/native/permission-bubble`, GPL-3.0, adapted from AltTab), opens
//! the list and points at one control at a time.
//!
//! The helper exits by itself when its panel closes or System Settings quits.
//! Drifty additionally stops it when the permission is granted, when the
//! person comes back to Drifty's window, when a newer guide starts, or after
//! [`GUIDE_LIFETIME`]. Its stdin is a pipe held here, so it also ends when
//! Drifty exits.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

/// Bundle-relative location of the helper, written by
/// `scripts/build-screen-context-release.mjs`.
pub(crate) const HELPER_RESOURCE: &str = "permission-guide/drifty-permission-guide";
/// Step-by-step guide for the macOS 27.3 Accessibility pane.
pub(crate) const BUBBLE_RESOURCE: &str = "permission-guide/drifty-permission-bubble";
/// A guide nobody finished must not stay on screen indefinitely.
const GUIDE_LIFETIME: Duration = Duration::from_secs(15 * 60);
const WATCH_INTERVAL: Duration = Duration::from_millis(500);
/// Drifty is still frontmost for a moment after the click that opened the
/// guide; only a return after System Settings took over counts.
const RETURN_GRACE: Duration = Duration::from_millis(1500);

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum GuidePane {
    Accessibility,
    ScreenRecording,
}

impl GuidePane {
    pub(crate) fn helper_argument(self) -> &'static str {
        match self {
            Self::Accessibility => "accessibility",
            Self::ScreenRecording => "screenRecording",
        }
    }
}

struct GuideRun {
    child: Child,
    generation: u64,
}

#[derive(Default)]
pub struct PermissionGuideState {
    current: Mutex<Option<GuideRun>>,
    generation: Mutex<u64>,
}

/// The installed `.app` that holds this executable, if Drifty runs from one
/// that can be dragged into a privacy list. A Gatekeeper-translocated copy
/// lives at a random read-only path, and a development binary has no bundle.
pub(crate) fn draggable_app_bundle(executable: &Path) -> Option<PathBuf> {
    let macos_dir = executable.parent()?;
    let contents_dir = macos_dir.parent()?;
    let bundle = contents_dir.parent()?;
    let is_bundle = macos_dir.file_name()? == "MacOS"
        && contents_dir.file_name()? == "Contents"
        && bundle
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("app"));
    if !is_bundle || bundle.to_string_lossy().contains("/AppTranslocation/") {
        return None;
    }
    Some(bundle.to_path_buf())
}

pub(crate) fn helper_arguments(pane: GuidePane, app_bundle: &Path, language: &str) -> Vec<String> {
    vec![
        "--pane".to_string(),
        pane.helper_argument().to_string(),
        "--app".to_string(),
        app_bundle.to_string_lossy().into_owned(),
        "--locale".to_string(),
        language.to_string(),
    ]
}

/// `widen` asks the bubble to start from removing an existing limited grant.
pub(crate) fn bubble_arguments(app_bundle: &Path, language: &str, widen: bool) -> Vec<String> {
    let mut arguments = vec![
        "--app".to_string(),
        app_bundle.to_string_lossy().into_owned(),
        "--locale".to_string(),
        language.to_string(),
    ];
    if widen {
        arguments.push("--widen".to_string());
    }
    arguments
}

fn bundled_helper(app: &AppHandle, resource: &str) -> Option<PathBuf> {
    app.path()
        .resolve(resource, tauri::path::BaseDirectory::Resource)
        .ok()
        .filter(|path| path.is_file())
}

/// The helper to run and its arguments, when this install has one and runs
/// from an app bundle macOS can list.
#[cfg(target_os = "macos")]
fn launch_plan(app: &AppHandle, pane: GuidePane) -> Option<(PathBuf, Vec<String>)> {
    use super::accessibility;

    let bundle = std::env::current_exe()
        .ok()
        .and_then(|executable| draggable_app_bundle(&executable))?;
    let language = crate::tray::latest_tray_language(app).tag();
    if pane == GuidePane::Accessibility && accessibility::uses_protection_override() {
        if let Some(bubble) = bundled_helper(app, BUBBLE_RESOURCE) {
            // On 27.3 this shows no dialog; it puts Drifty under "Recently
            // Requested" in the list's add menu, where the bubble points.
            let widen = accessibility::accessibility_trusted(true);
            return Some((bubble, bubble_arguments(&bundle, language, widen)));
        }
    }
    let helper = bundled_helper(app, HELPER_RESOURCE)?;
    Some((helper, helper_arguments(pane, &bundle, language)))
}

/// Shows the guide for `pane` and returns true, or returns false when this
/// install cannot show it so the caller opens System Settings itself.
/// `granted` lets the guide close and bring Drifty back once the permission
/// is on.
#[cfg(target_os = "macos")]
pub(crate) fn open(app: &AppHandle, pane: GuidePane, granted: Option<fn() -> bool>) -> bool {
    use std::process::{Command, Stdio};

    // Already allowed: the caller opens System Settings for whatever else the
    // person wants to change there.
    if granted.is_some_and(|granted| granted()) {
        return false;
    }
    let Some((helper, arguments)) = launch_plan(app, pane) else {
        return false;
    };
    let Some(state) = app.try_state::<PermissionGuideState>() else {
        return false;
    };
    stop_current(app);
    let generation = {
        let Ok(mut generation) = state.generation.lock() else {
            return false;
        };
        *generation += 1;
        *generation
    };
    let Ok(mut current) = state.current.lock() else {
        return false;
    };
    let child = match Command::new(&helper)
        .args(arguments)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(child) => child,
        Err(error) => {
            eprintln!("could not start the permission guide: {error}");
            return false;
        }
    };
    *current = Some(GuideRun { child, generation });
    drop(current);
    let watched = app.clone();
    std::thread::spawn(move || watch(watched, generation, pane, granted));
    true
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn open(_app: &AppHandle, _pane: GuidePane, _granted: Option<fn() -> bool>) -> bool {
    false
}

/// Stops the guide on screen, if any.
pub(crate) fn stop_current(app: &AppHandle) {
    let Some(state) = app.try_state::<PermissionGuideState>() else {
        return;
    };
    let run = state
        .current
        .lock()
        .ok()
        .and_then(|mut current| current.take());
    if let Some(mut run) = run {
        end_child(&mut run.child);
    }
}

fn end_child(child: &mut Child) {
    // Closing stdin asks the helper to finish; a helper that does not answer
    // within a second is killed.
    drop(child.stdin.take());
    for _ in 0..10 {
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
}

enum WatchOutcome {
    Continue,
    Finished,
    /// The helper ended by itself.
    Exited,
    Close {
        reveal_drifty: bool,
    },
}

/// The bubble ends by itself once access to chosen apps is set up, which the
/// all-apps `granted` check deliberately does not count.
#[cfg(target_os = "macos")]
fn exited_with_access(pane: GuidePane) -> bool {
    use super::accessibility;
    pane == GuidePane::Accessibility
        && accessibility::uses_protection_override()
        && accessibility::accessibility_trusted(false)
}

#[cfg(not(target_os = "macos"))]
fn exited_with_access(_pane: GuidePane) -> bool {
    false
}

fn reveal_drifty_window(app: &AppHandle) {
    let main_thread_app = app.clone();
    let _ = app.run_on_main_thread(move || crate::reveal_main_window(&main_thread_app));
}

fn watch(app: AppHandle, generation: u64, pane: GuidePane, granted: Option<fn() -> bool>) {
    let started = Instant::now();
    let mut left_drifty = false;
    loop {
        std::thread::sleep(WATCH_INTERVAL);
        let Some(state) = app.try_state::<PermissionGuideState>() else {
            return;
        };
        let outcome = {
            let Ok(mut current) = state.current.lock() else {
                return;
            };
            match current.as_mut() {
                Some(run) if run.generation == generation => match run.child.try_wait() {
                    Ok(None) => WatchOutcome::Continue,
                    _ => {
                        current.take();
                        WatchOutcome::Exited
                    }
                },
                // Stopped, or replaced by a newer guide that has its own watch.
                _ => WatchOutcome::Finished,
            }
        };
        if matches!(outcome, WatchOutcome::Exited) && exited_with_access(pane) {
            reveal_drifty_window(&app);
        }
        if matches!(outcome, WatchOutcome::Finished | WatchOutcome::Exited) {
            return;
        }
        let main_focused = app
            .get_webview_window(crate::MAIN_WINDOW_LABEL)
            .and_then(|window| window.is_focused().ok())
            .unwrap_or(false);
        if !main_focused {
            left_drifty = true;
        }
        let outcome = if granted.is_some_and(|granted| granted()) {
            WatchOutcome::Close {
                reveal_drifty: true,
            }
        } else if left_drifty && main_focused && started.elapsed() > RETURN_GRACE {
            WatchOutcome::Close {
                reveal_drifty: false,
            }
        } else if started.elapsed() > GUIDE_LIFETIME {
            WatchOutcome::Close {
                reveal_drifty: false,
            }
        } else {
            WatchOutcome::Continue
        };
        if let WatchOutcome::Close { reveal_drifty } = outcome {
            let run = state.current.lock().ok().and_then(|mut current| {
                if current
                    .as_ref()
                    .is_some_and(|run| run.generation == generation)
                {
                    current.take()
                } else {
                    None
                }
            });
            if let Some(mut run) = run {
                end_child(&mut run.child);
                if reveal_drifty {
                    reveal_drifty_window(&app);
                }
            }
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_installed_app_bundle_can_be_dragged() {
        assert_eq!(
            draggable_app_bundle(Path::new("/Applications/drifty.app/Contents/MacOS/drifty")),
            Some(PathBuf::from("/Applications/drifty.app"))
        );
        assert_eq!(
            draggable_app_bundle(Path::new(
                "/Users/me/Applications/Drifty.APP/Contents/MacOS/drifty"
            )),
            Some(PathBuf::from("/Users/me/Applications/Drifty.APP"))
        );
    }

    #[test]
    fn translocated_copies_and_development_binaries_fall_back() {
        assert_eq!(
            draggable_app_bundle(Path::new(
                "/private/var/folders/ab/T/AppTranslocation/1E2/d/drifty.app/Contents/MacOS/drifty"
            )),
            None
        );
        assert_eq!(
            draggable_app_bundle(Path::new("/repo/src-tauri/target/debug/drifty")),
            None
        );
        assert_eq!(
            draggable_app_bundle(Path::new("/tmp/drifty.app/Contents/Resources/drifty")),
            None
        );
    }

    #[test]
    fn bubble_starts_from_removal_only_when_widening_a_limited_grant() {
        let bundle = Path::new("/Applications/drifty.app");
        assert_eq!(
            bubble_arguments(bundle, "ko", false),
            ["--app", "/Applications/drifty.app", "--locale", "ko"]
        );
        assert_eq!(
            bubble_arguments(bundle, "ko", true).last().unwrap(),
            "--widen"
        );
    }

    #[test]
    fn helper_receives_the_pane_bundle_and_display_language() {
        assert_eq!(
            helper_arguments(
                GuidePane::Accessibility,
                Path::new("/Applications/drifty.app"),
                "pt-BR"
            ),
            vec![
                "--pane",
                "accessibility",
                "--app",
                "/Applications/drifty.app",
                "--locale",
                "pt-BR"
            ]
        );
        assert_eq!(
            helper_arguments(
                GuidePane::ScreenRecording,
                Path::new("/Applications/drifty.app"),
                "ko"
            )[..2],
            ["--pane", "screenRecording"]
        );
    }
}
