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
        NSAlert, NSApplication, NSApplicationActivationOptions, NSBackingStoreType, NSButton,
        NSColor, NSFont, NSForegroundColorAttributeName, NSImageView, NSModalPanelWindowLevel,
        NSPanel, NSRunningApplication, NSTextField, NSView, NSWindow, NSWindowAnimationBehavior,
        NSWindowCollectionBehavior, NSWindowStyleMask, NSWindowTitleVisibility, NSWorkspace,
    };
    use objc2_foundation::{
        NSAttributedString, NSDictionary, NSObject, NSPoint, NSProcessInfo, NSRect, NSSize,
        NSString,
    };
    use tauri::async_runtime::Sender;
    use uuid::Uuid;

    struct Open {
        id: Uuid,
        window: Retained<NSWindow>,
        _alert: Option<Retained<NSAlert>>,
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

    define_class!(
        #[unsafe(super(NSPanel, NSWindow, objc2_app_kit::NSResponder, NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "DriftyRecentHistoryPanel"]
        #[ivars = ()]
        struct Panel;

        impl Panel {
            #[unsafe(method(canBecomeKeyWindow))]
            fn can_become_key(&self) -> bool { true }

            #[unsafe(method(canBecomeMainWindow))]
            fn can_become_main(&self) -> bool { false }
        }
    );

    fn finish(chosen: bool) -> Option<Retained<NSRunningApplication>> {
        let open = OPEN.take()?;
        open.window.orderOut(None);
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
        if NSProcessInfo::processInfo()
            .operatingSystemVersion()
            .majorVersion
            >= 27
        {
            let window = standalone_panel(mtm, title, body, confirm, dismiss, destructive, &target);
            OPEN.set(Some(Open {
                id,
                window: window.clone(),
                _alert: None,
                _target: target,
                answer,
                previous,
            }));
            window.makeKeyAndOrderFront(None);
            return;
        }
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
            window,
            _alert: Some(alert),
            _target: target,
            answer,
            previous,
        }));
    }

    fn frame(x: f64, y: f64, width: f64, height: f64) -> NSRect {
        NSRect::new(NSPoint::new(x, y), NSSize::new(width, height))
    }

    /// On macOS 27 the NSAlert glass frame can appear without its controls over
    /// another app's full-screen space. Use a standalone AppKit panel there.
    fn standalone_panel(
        mtm: MainThreadMarker,
        title: &str,
        body: &str,
        confirm: Option<&str>,
        dismiss: &str,
        destructive: bool,
        target: &Target,
    ) -> Retained<NSWindow> {
        const PAD: f64 = 24.0;
        const GAP: f64 = 8.0;
        const BUTTON_HEIGHT: f64 = 28.0;
        let button = |text: &str, action| unsafe {
            NSButton::buttonWithTitle_target_action(
                &NSString::from_str(text),
                Some(target),
                Some(action),
                mtm,
            )
        };
        let cancel = button(dismiss, sel!(dismiss:));
        cancel.setKeyEquivalent(&NSString::from_str("\u{1b}"));
        let confirm = confirm.map(|title| {
            let button = button(title, sel!(confirm:));
            button.setKeyEquivalent(&NSString::new());
            if destructive {
                button.setHasDestructiveAction(true);
                let attributes = NSDictionary::from_retained_objects(
                    &[unsafe { NSForegroundColorAttributeName }],
                    &[NSColor::systemRedColor().into_super().into_super()],
                );
                let red_title = unsafe {
                    NSAttributedString::new_with_attributes(&NSString::from_str(title), &attributes)
                };
                button.setAttributedTitle(&red_title);
            }
            button
        });
        let required_button_width = |b: &NSButton| b.intrinsicContentSize().width + 16.0;
        let button_width = confirm
            .as_ref()
            .map_or(required_button_width(&cancel), |button| {
                required_button_width(&cancel).max(required_button_width(button)) * 2.0 + GAP
            });
        let text_width = button_width.max(252.0);
        let width = text_width + 2.0 * PAD;
        let label = |text: &str, bold: bool| {
            let label = NSTextField::wrappingLabelWithString(&NSString::from_str(text), mtm);
            let font = if bold {
                NSFont::boldSystemFontOfSize(13.0)
            } else {
                NSFont::systemFontOfSize(13.0)
            };
            label.setFont(Some(&font));
            label.setPreferredMaxLayoutWidth(text_width);
            let size = label
                .cell()
                .map(|cell| cell.cellSizeForBounds(frame(0.0, 0.0, text_width, 1000.0)));
            let height = size.map_or(18.0, |s| s.height.ceil().max(18.0));
            (label, height)
        };
        let (message, message_height) = label(body, false);
        let (heading, heading_height) = label(title, true);
        let message_y = PAD + BUTTON_HEIGHT + 12.0;
        let heading_y = message_y + message_height + GAP;
        let icon_y = heading_y + heading_height + 14.0;
        let bounds = frame(0.0, 0.0, width, icon_y + 48.0 + PAD);
        let panel: Retained<Panel> = unsafe {
            msg_send![
                super(Panel::alloc(mtm).set_ivars(())),
                initWithContentRect: bounds,
                styleMask: NSWindowStyleMask::Titled | NSWindowStyleMask::FullSizeContentView | NSWindowStyleMask::NonactivatingPanel,
                backing: NSBackingStoreType::Buffered,
                defer: false,
            ]
        };
        unsafe { panel.setReleasedWhenClosed(false) };
        panel.setTitle(&NSString::from_str(title));
        panel.setTitleVisibility(NSWindowTitleVisibility::Hidden);
        panel.setTitlebarAppearsTransparent(true);
        panel.setHidesOnDeactivate(false);
        panel.setFloatingPanel(true);
        panel.setOpaque(true);
        panel.setBackgroundColor(Some(&NSColor::windowBackgroundColor()));
        panel.setLevel(NSModalPanelWindowLevel);
        panel.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllApplications
                | NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
        panel.setAnimationBehavior(NSWindowAnimationBehavior::None);
        let content = NSView::initWithFrame(NSView::alloc(mtm), bounds);
        if let Some(icon) = NSApplication::sharedApplication(mtm).applicationIconImage() {
            let icon = NSImageView::imageViewWithImage(&icon, mtm);
            icon.setFrame(frame(PAD, icon_y, 48.0, 48.0));
            content.addSubview(&icon);
        }
        heading.setFrame(frame(PAD, heading_y, text_width, heading_height));
        content.addSubview(&heading);
        message.setFrame(frame(PAD, message_y, text_width, message_height));
        content.addSubview(&message);
        let column_width = if confirm.is_some() {
            (text_width - GAP) / 2.0
        } else {
            text_width
        };
        cancel.setFrame(frame(PAD, PAD, column_width, BUTTON_HEIGHT));
        content.addSubview(&cancel);
        if let Some(confirm) = confirm {
            confirm.setFrame(frame(
                PAD + column_width + GAP,
                PAD,
                column_width,
                BUTTON_HEIGHT,
            ));
            content.addSubview(&confirm);
        }
        panel.setContentView(Some(&content));
        panel.setInitialFirstResponder(Some(&cancel));
        panel.center();
        Retained::into_super(Retained::into_super(panel))
    }
}
