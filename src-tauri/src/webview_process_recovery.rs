//! Reopen a macOS window whose WebKit page process ended.
//!
//! WebKit ends every page process when its GPU process stops responding
//! repeatedly, which a slow login can cause. Tauri then reloads the page, but a
//! reload does nothing before the first page has committed: there is no history
//! item yet, so the window stays blank until Drifty restarts. Such a window
//! loads its own address again instead. A page that had already opened is still
//! reloaded where it was.

use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use tauri::{
    plugin::{Builder, TauriPlugin},
    webview::PageLoadEvent,
    Manager, Runtime, Url, Webview,
};

/// Waits before each attempt. The first is immediate, as Tauri's reload was;
/// later ones give a Mac that is still starting time to answer.
const RETRY_DELAYS: [Duration; 6] = [
    Duration::ZERO,
    Duration::from_secs(2),
    Duration::from_secs(5),
    Duration::from_secs(15),
    Duration::from_secs(30),
    Duration::from_secs(60),
];
/// A page that stayed up this long starts again from the first wait.
const STABLE_AFTER: Duration = Duration::from_secs(5 * 60);

#[derive(Default)]
struct Page {
    /// The address the window was created with.
    address: Option<Url>,
    /// Set once any page committed; WebKit can reload from then on.
    opened: bool,
    attempts: usize,
    last_end: Option<Instant>,
}

#[derive(Default)]
pub(crate) struct WebviewProcessRecovery {
    pages: Mutex<HashMap<String, Page>>,
}

#[derive(Debug, PartialEq)]
struct Attempt {
    number: usize,
    delay: Duration,
}

impl WebviewProcessRecovery {
    /// A label can be used again by a later window, which starts over.
    fn window_created(&self, label: &str, address: Option<Url>) {
        let mut pages = self.pages.lock().expect("webview recovery state");
        let page = Page {
            address,
            ..Page::default()
        };
        pages.insert(label.to_owned(), page);
    }

    fn page_opened(&self, label: &str) {
        let mut pages = self.pages.lock().expect("webview recovery state");
        pages.entry(label.to_owned()).or_default().opened = true;
    }

    /// The next attempt, or None once the waits are used up.
    fn process_ended(&self, label: &str, now: Instant) -> Option<Attempt> {
        let mut pages = self.pages.lock().expect("webview recovery state");
        let page = pages.entry(label.to_owned()).or_default();
        if page
            .last_end
            .is_some_and(|last| now.duration_since(last) >= STABLE_AFTER)
        {
            page.attempts = 0;
        }
        page.last_end = Some(now);
        let delay = *RETRY_DELAYS.get(page.attempts)?;
        page.attempts += 1;
        Some(Attempt {
            number: page.attempts,
            delay,
        })
    }

    /// The address to open again, or None when WebKit can reload the page.
    /// Read when the wait ends: an earlier attempt may have opened it since.
    fn address_to_reopen(&self, label: &str) -> Option<Url> {
        let pages = self.pages.lock().expect("webview recovery state");
        let page = pages.get(label)?;
        if page.opened {
            return None;
        }
        page.address.clone()
    }
}

/// Learns each window's address and whether its page opened.
pub(crate) fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("webview-process-recovery")
        .setup(|app, _| {
            app.manage(WebviewProcessRecovery::default());
            Ok(())
        })
        .on_webview_ready(|webview| {
            // Read now rather than from a navigation callback: those wait for
            // the page process, which may end before it answers once.
            let label = webview.label().to_owned();
            let app = webview.app_handle().clone();
            let read = webview.with_webview(move |platform| {
                let address = requested_address(&platform);
                app.state::<WebviewProcessRecovery>()
                    .window_created(&label, address);
            });
            if let Err(error) = read {
                eprintln!("[webview] could not read a window address: {error}");
            }
        })
        .on_page_load(|webview, payload| {
            // Started is WebKit's commit, which creates the history item.
            if payload.event() == PageLoadEvent::Started {
                webview
                    .state::<WebviewProcessRecovery>()
                    .page_opened(webview.label());
            }
        })
        .build()
}

/// The address WebKit was asked to open. Tauri's `Webview::url` panics when
/// there is none.
fn requested_address(platform: &tauri::webview::PlatformWebview) -> Option<Url> {
    use objc2::{msg_send, rc::Retained, runtime::AnyObject};
    use objc2_foundation::{NSString, NSURL};

    // SAFETY: on macOS `inner` is the live WKWebView, used on the main thread.
    let address: Option<Retained<NSString>> = unsafe {
        let webview = &*platform.inner().cast::<AnyObject>();
        let url: Option<Retained<NSURL>> = msg_send![webview, URL];
        url.and_then(|url| url.absoluteString())
    };
    address?.to_string().parse().ok()
}

pub(crate) fn on_process_ended<R: Runtime>(webview: &Webview<R>) {
    let label = webview.label().to_owned();
    let Some(attempt) = webview
        .state::<WebviewProcessRecovery>()
        .process_ended(&label, Instant::now())
    else {
        let report = format!("Web page process for {label} kept ending; no more reloads");
        eprintln!("[webview] {report}");
        sentry::capture_message(&report, sentry::Level::Error);
        return;
    };
    eprintln!(
        "[webview] page process for {label} ended; opening it again in {}s (attempt {})",
        attempt.delay.as_secs(),
        attempt.number
    );
    if attempt.delay.is_zero() {
        reopen(webview);
        return;
    }
    let webview = webview.clone();
    std::thread::spawn(move || {
        std::thread::sleep(attempt.delay);
        reopen(&webview);
    });
}

fn reopen<R: Runtime>(webview: &Webview<R>) {
    let address = webview
        .state::<WebviewProcessRecovery>()
        .address_to_reopen(webview.label());
    let result = match address {
        Some(url) => webview.navigate(url),
        None => webview.reload(),
    };
    if let Err(error) = result {
        eprintln!(
            "[webview] could not open {} again: {error}",
            webview.label()
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(value: &str) -> Url {
        value.parse().expect("test URL")
    }

    #[test]
    fn a_page_that_never_opened_gets_its_own_address_again() {
        let recovery = WebviewProcessRecovery::default();
        let pet = url("tauri://localhost/index.html?driftySurface=pet-mode");
        recovery.window_created("main", Some(url("tauri://localhost")));
        recovery.window_created("pet-mode", Some(pet.clone()));

        assert_eq!(recovery.address_to_reopen("pet-mode"), Some(pet));
        recovery.page_opened("main");
        assert_eq!(recovery.address_to_reopen("main"), None);
    }

    #[test]
    fn a_new_window_with_the_same_label_starts_over() {
        let recovery = WebviewProcessRecovery::default();
        let now = Instant::now();
        recovery.window_created("auth", Some(url("tauri://localhost/first")));
        recovery.page_opened("auth");
        recovery.process_ended("auth", now);
        let second = url("tauri://localhost/second");
        recovery.window_created("auth", Some(second.clone()));
        assert_eq!(recovery.address_to_reopen("auth"), Some(second));
        assert_eq!(
            recovery.process_ended("auth", now).map(|a| a.number),
            Some(1)
        );
    }

    #[test]
    fn repeated_ends_wait_longer_and_then_stop() {
        let recovery = WebviewProcessRecovery::default();
        let now = Instant::now();
        for (index, delay) in RETRY_DELAYS.into_iter().enumerate() {
            assert_eq!(
                recovery.process_ended("main", now),
                Some(Attempt {
                    number: index + 1,
                    delay
                })
            );
        }
        assert_eq!(recovery.process_ended("main", now), None);
        // Each window counts its own ends.
        assert!(recovery.process_ended("pet-mode", now).is_some());
    }

    #[test]
    fn a_page_that_stayed_up_starts_over() {
        let recovery = WebviewProcessRecovery::default();
        let now = Instant::now();
        for _ in 0..RETRY_DELAYS.len() {
            recovery.process_ended("main", now);
        }
        // The longest wait alone must not count as staying up.
        assert!(STABLE_AFTER > RETRY_DELAYS[RETRY_DELAYS.len() - 1] * 2);
        let attempt = recovery
            .process_ended("main", now + STABLE_AFTER)
            .expect("a fresh attempt");
        assert_eq!(attempt.number, 1);
    }
}
