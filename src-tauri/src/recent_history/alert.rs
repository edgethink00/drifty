//! The macOS system alert for a tray deletion. The webview owns the wording and
//! the decision flow; this only shows one alert and reports the button.
use tauri::WebviewWindow;
use uuid::Uuid;

/// Returns whether the confirming button was chosen. A newer alert or a
/// dismissed selection closes this one as not chosen. Other platforms report an
/// error, and the webview uses its own dialog.
#[tauri::command]
pub(crate) async fn recent_history_alert(
    window: WebviewWindow,
    id: Uuid,
    title: String,
    body: String,
    confirm: Option<String>,
    dismiss: String,
    destructive: bool,
) -> Result<bool, &'static str> {
    super::main_window(&window)?;
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (id, title, body, confirm, dismiss, destructive);
        Err(super::UNAVAILABLE)
    }
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        let (sender, mut receiver) = tauri::async_runtime::channel(1);
        window
            .app_handle()
            .run_on_main_thread(move || {
                macos::show(
                    id,
                    &title,
                    &body,
                    confirm.as_deref(),
                    &dismiss,
                    destructive,
                    sender,
                );
            })
            .map_err(|_| super::UNAVAILABLE)?;
        receiver.recv().await.ok_or(super::UNAVAILABLE)
    }
}

#[cfg(target_os = "macos")]
pub(super) fn close(app: &tauri::AppHandle, id: Uuid) {
    let _ = app.run_on_main_thread(move || macos::close(id));
}

#[cfg(target_os = "macos")]
mod macos {
    use std::cell::RefCell;

    use objc2::{
        define_class, msg_send, rc::Retained, runtime::AnyObject, sel, MainThreadMarker,
        MainThreadOnly,
    };
    use objc2_app_kit::{
        NSAlert, NSApplicationActivationOptions, NSButton, NSModalPanelWindowLevel,
        NSRunningApplication, NSWindowCollectionBehavior, NSWindowStyleMask, NSWorkspace,
    };
    use objc2_foundation::{NSObject, NSString};
    use tauri::async_runtime::Sender;
    use uuid::Uuid;

    struct Open {
        id: Uuid,
        alert: Retained<NSAlert>,
        _target: Retained<Target>,
        answer: Sender<bool>,
        /// The other app in use when the alert opened.
        previous: Option<Retained<NSRunningApplication>>,
    }

    thread_local! {
        static OPEN: RefCell<Option<Open>> = const { RefCell::new(None) };
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "DriftyRecentHistoryAlertTarget"]
        #[ivars = ()]
        struct Target;

        impl Target {
            #[unsafe(method(confirm:))]
            fn confirm(&self, _sender: Option<&AnyObject>) {
                press(true);
            }

            #[unsafe(method(dismiss:))]
            fn dismiss(&self, _sender: Option<&AnyObject>) {
                press(false);
            }
        }
    );

    fn finish(chosen: bool) -> Option<Retained<NSRunningApplication>> {
        let open = OPEN.take()?;
        open.alert.window().orderOut(None);
        let _ = open.answer.try_send(chosen);
        open.previous
    }

    /// Clicking a button activates Drifty, so hand focus back. An alert closed
    /// by another choice leaves focus to whatever that choice opened.
    fn press(chosen: bool) {
        let previous = finish(chosen);
        if let Some(previous) =
            previous.filter(|_| NSRunningApplication::currentApplication().isActive())
        {
            previous.activateWithOptions(NSApplicationActivationOptions::empty());
        }
    }

    pub(super) fn close(id: Uuid) {
        if OPEN.with_borrow(|open| open.as_ref().is_some_and(|open| open.id == id)) {
            finish(false);
        }
    }

    /// `NSAlert::runModal` activates Drifty, which raises its window over the
    /// app in use, and blocks the main thread. A nonactivating panel takes the
    /// keyboard and leaves that app, and the tray menu, as they were.
    pub(super) fn show(
        id: Uuid,
        title: &str,
        body: &str,
        confirm: Option<&str>,
        dismiss: &str,
        destructive: bool,
        answer: Sender<bool>,
    ) {
        // Dropping `answer` reports that no alert was shown.
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        finish(false);
        let previous = NSWorkspace::sharedWorkspace()
            .frontmostApplication()
            .filter(|app| *app != NSRunningApplication::currentApplication());
        let target: Retained<Target> =
            unsafe { msg_send![super(Target::alloc(mtm).set_ivars(())), init] };
        let alert = NSAlert::init(NSAlert::alloc(mtm));
        alert.setMessageText(&NSString::from_str(title));
        alert.setInformativeText(&NSString::from_str(body));
        let button = |title: &str, action| -> Retained<NSButton> {
            let button = alert.addButtonWithTitle(&NSString::from_str(title));
            unsafe {
                button.setTarget(Some(&target));
                button.setAction(Some(action));
            }
            button
        };
        if let Some(confirm) = confirm {
            let confirm = button(confirm, sel!(confirm:));
            if destructive {
                // Return must not delete.
                confirm.setHasDestructiveAction(true);
                confirm.setKeyEquivalent(&NSString::new());
            }
        }
        let dismiss = button(dismiss, sel!(dismiss:));
        alert.layout();
        if confirm.is_some() {
            dismiss.setKeyEquivalent(&NSString::from_str("\u{1b}"));
        }

        let window = alert.window();
        window.setStyleMask(window.styleMask() | NSWindowStyleMask::NonactivatingPanel);
        window.setLevel(NSModalPanelWindowLevel);
        window.setCollectionBehavior(
            NSWindowCollectionBehavior::MoveToActiveSpace
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
        window.center();
        window.makeKeyAndOrderFront(None);
        OPEN.set(Some(Open {
            id,
            alert,
            _target: target,
            answer,
            previous,
        }));
    }
}
