import ApplicationServices
import Cocoa

// The few things the AltTab files under AltTab/ expect from the AltTab app, answered for Drifty.

protocol SwitcherAuxiliarySurface: AnyObject {}

enum App {
    static var shared: NSApplication { NSApplication.shared }
    static var bundlePath = Bundle.main.bundlePath
    static var name: String {
        let name = FileManager.default.displayName(atPath: bundlePath)
        return name.hasSuffix(".app") ? String(name.dropLast(4)) : name
    }
    static var icon: NSImage { NSWorkspace.shared.icon(forFile: bundlePath) }
}

/// Shadows Foundation's lookup: this bare executable has no main-bundle translations.
func NSLocalizedString(_ key: String, comment: String) -> String { GuideSession.text[key] ?? key }

enum GuideSession {
    static var text = GuideText.table(for: nil)
    /// Drifty already had access to chosen apps and the person came to allow all apps.
    static var widening = false
    /// Last moment the app picker or the editor of chosen apps was open.
    static var triedAt: Date?
    /// The short wait keeps the bubble still while the picker hands over to the next sheet.
    static var retrying: Bool { triedAt.map { Date().timeIntervalSince($0) > 1 } ?? false }

    static func finish() {
        PermissionGuide.stop()
        exit(0)
    }
}

enum AccessibilityPermission {
    // Drifty starts this helper, so macOS answers for Drifty here.
    static var hasPartialAccess: Bool { GuideSession.widening }

    static var finishesOnList: Bool {
        guard AXIsProcessTrusted() else { GuideSession.widening = false; return false }
        return !GuideSession.widening
    }
}

/// Drifty uses this guide only for the Accessibility pane.
enum ScreenRecordingPermission { static let status = PermissionStatus.notGranted }
enum PermissionRecordingRow {
    static func switchFrame(pid: pid_t, windowID: CGWindowID, bounds: CGRect, pane: String) -> CGRect? { nil }
}
enum PermissionsWindow { static var shared: NSWindow? }
enum SystemPermissions { static func checkPermissionsSoon() {} }

/// AltTab listens to private WindowServer events. A short poll of the public window list
/// needs no private call.
enum WindowServerEvents {
    private static var timer: Timer?

    static func watchPermissionGuide(_ windows: Set<CGWindowID>) {
        if windows.isEmpty { timer?.invalidate(); timer = nil; return }
        guard timer == nil else { return }
        timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in PermissionGuide.refreshActive() }
    }
}

final class ProMascotView: NSImageView {
    init() {
        super.init(frame: .zero)
        imageScaling = .scaleProportionallyUpOrDown
        image = App.icon
    }

    required init?(coder: NSCoder) { fatalError() }
}

extension NSView {
    func addSubviews(_ views: [NSView]) { views.forEach(addSubview) }
    func withDrawingAppearance(_ draw: () -> Void) { effectiveAppearance.performAsCurrentDrawingAppearance(draw) }
}
