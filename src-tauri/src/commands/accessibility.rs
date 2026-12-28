use serde::Serialize;
use tauri::{async_runtime, AppHandle};

#[derive(Debug, Clone, Copy, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessibilityPermissionStatus {
    pub granted: bool,
    pub required: bool,
    pub platform: &'static str,
    /// Use both components to match the privacy page and setup on the running OS.
    pub macos_major_version: Option<u32>,
    pub macos_minor_version: Option<u32>,
    /// None means the system exposes no live all-apps check. It is not a denial.
    pub limited_to_selected_apps: Option<bool>,
}

#[tauri::command]
pub async fn accessibility_get_status() -> Result<AccessibilityPermissionStatus, String> {
    async_runtime::spawn_blocking(accessibility_status)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn accessibility_request_access(
    app: AppHandle,
) -> Result<AccessibilityPermissionStatus, String> {
    async_runtime::spawn_blocking(move || request_accessibility_access(&app))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(target_os = "macos")]
fn accessibility_status() -> AccessibilityPermissionStatus {
    let (macos_major_version, macos_minor_version) = macos_version();
    let granted = accessibility_trusted(false);
    AccessibilityPermissionStatus {
        granted,
        required: true,
        platform: "macos",
        macos_major_version,
        macos_minor_version,
        limited_to_selected_apps: if granted && uses_protection_override() {
            trusted_for_all_apps().map(|trusted| !trusted)
        } else {
            None
        },
    }
}

#[cfg(target_os = "macos")]
fn macos_version() -> (Option<u32>, Option<u32>) {
    use objc2_foundation::NSProcessInfo;

    let version = NSProcessInfo::processInfo().operatingSystemVersion();
    (
        u32::try_from(version.majorVersion)
            .ok()
            .filter(|major| *major > 0),
        u32::try_from(version.minorVersion).ok(),
    )
}

#[cfg(target_os = "macos")]
pub(crate) fn uses_protection_override() -> bool {
    let (major, minor) = macos_version();
    matches!((major, minor), (Some(27), Some(3..)) | (Some(28..), _))
}

#[cfg(target_os = "macos")]
fn trusted_for_all_apps() -> Option<bool> {
    use core_foundation::{
        base::TCFType,
        dictionary::CFDictionary,
        string::{CFString, CFStringRef},
    };

    // The public constants first ship in 27.3, after our minimum build SDK.
    // Unlike event-posting preflight, this checks the current AX grant scope.
    fn system_string(symbol: &std::ffi::CStr) -> Option<CFString> {
        // These symbols name exported, process-lifetime CFStringRef variables.
        let address =
            unsafe { libc::dlsym(libc::RTLD_DEFAULT, symbol.as_ptr()) }.cast::<CFStringRef>();
        if address.is_null() {
            return None;
        }
        let value = unsafe { *address };
        (!value.is_null()).then(|| unsafe { CFString::wrap_under_get_rule(value) })
    }

    let target = system_string(c"kAXTrustedCheckOptionTargetBundleIdentifier")?;
    let all_apps = system_string(c"kAXTrustedCheckTargetAllApplications")?;
    let options = CFDictionary::from_CFType_pairs(&[(target.as_CFType(), all_apps.as_CFType())]);
    Some(check_ax_options(&options))
}

#[cfg(target_os = "windows")]
fn accessibility_status() -> AccessibilityPermissionStatus {
    // Windows foreground-window and UI Automation capture has no macOS-style
    // per-app Accessibility grant. Treat capture as ready and tell the shared
    // renderer that it must not present a permission the user cannot grant.
    AccessibilityPermissionStatus {
        granted: true,
        required: false,
        platform: "windows",
        macos_major_version: None,
        macos_minor_version: None,
        limited_to_selected_apps: None,
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn accessibility_status() -> AccessibilityPermissionStatus {
    AccessibilityPermissionStatus {
        granted: false,
        required: false,
        platform: "other",
        macos_major_version: None,
        macos_minor_version: None,
        limited_to_selected_apps: None,
    }
}

#[cfg(target_os = "macos")]
fn request_accessibility_access(app: &AppHandle) -> Result<AccessibilityPermissionStatus, String> {
    // An installed app shows the drag-to-grant panel beside System Settings
    // instead of the system prompt, so the person gets one instruction rather
    // than a dialog on top of the panel.
    if super::permission_guide::open(
        app,
        super::permission_guide::GuidePane::Accessibility,
        Some(accessibility_guide_completed as fn() -> bool),
    ) {
        return Ok(accessibility_status());
    }
    // 27.3's picker does not use the legacy Accessibility prompt. In the
    // no-helper path, the user can still add Drifty through System Settings.
    if uses_protection_override() || !accessibility_trusted(true) {
        open_accessibility_settings()?;
    }
    Ok(accessibility_status())
}

#[cfg(not(target_os = "macos"))]
fn request_accessibility_access(_app: &AppHandle) -> Result<AccessibilityPermissionStatus, String> {
    Ok(accessibility_status())
}

/// Keep the helper open while a known limited grant is being upgraded.
#[cfg(not(target_os = "macos"))]
pub(crate) fn accessibility_guide_completed() -> bool {
    false
}

#[cfg(target_os = "macos")]
pub(crate) fn accessibility_guide_completed() -> bool {
    let status = accessibility_status();
    status.granted && status.limited_to_selected_apps != Some(true)
}

#[cfg(target_os = "macos")]
pub(crate) fn accessibility_trusted(prompt: bool) -> bool {
    use core_foundation::{
        base::TCFType,
        boolean::CFBoolean,
        dictionary::CFDictionary,
        string::{CFString, CFStringRef},
    };

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        static kAXTrustedCheckOptionPrompt: CFStringRef;
    }

    let prompt_key = unsafe { CFString::wrap_under_get_rule(kAXTrustedCheckOptionPrompt) };
    let prompt_value = if prompt {
        CFBoolean::true_value()
    } else {
        CFBoolean::false_value()
    };
    let options =
        CFDictionary::from_CFType_pairs(&[(prompt_key.as_CFType(), prompt_value.as_CFType())]);
    check_ax_options(&options)
}

#[cfg(target_os = "macos")]
fn check_ax_options(
    options: &core_foundation::dictionary::CFDictionary<
        core_foundation::base::CFType,
        core_foundation::base::CFType,
    >,
) -> bool {
    use core_foundation::{
        base::{Boolean, TCFType},
        dictionary::CFDictionaryRef,
    };
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> Boolean;
    }
    unsafe { AXIsProcessTrustedWithOptions(options.as_concrete_TypeRef()) != 0 }
}

#[cfg(target_os = "macos")]
fn open_accessibility_settings() -> Result<(), String> {
    let urls = [
        "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Accessibility",
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
    ];
    let mut last_error = "No Accessibility settings URL configured".to_string();

    for url in urls {
        match std::process::Command::new("open").arg(url).status() {
            Ok(status) if status.success() => return Ok(()),
            Ok(status) => last_error = format!("System Settings returned status {status}"),
            Err(error) => last_error = error.to_string(),
        }
    }

    Err(last_error)
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::*;

    #[test]
    fn windows_reports_capture_ready_without_a_fake_permission_gate() {
        assert_eq!(
            accessibility_status(),
            AccessibilityPermissionStatus {
                granted: true,
                required: false,
                platform: "windows",
                macos_major_version: None,
                macos_minor_version: None,
                limited_to_selected_apps: None,
            }
        );
    }
}

#[cfg(all(test, target_os = "macos"))]
mod macos_tests {
    use super::*;

    #[test]
    fn reports_the_running_macos_major_version() {
        let major = accessibility_status()
            .macos_major_version
            .expect("macOS reports its version");
        // Drifty supports macOS 13 and later.
        assert!(major >= 13, "unexpected macOS major version {major}");
    }
}
