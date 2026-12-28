import Cocoa

// Opens the macOS 27.3 permission list and shows a bubble next to the control to use, one step
// at a time. Drifty launches it, keeps its stdin open while the guide may stay up, and stops it
// when access to all apps is granted. It ends by itself once Drifty has any access and the person
// is back on the list, when System Settings leaves that list, or after a time limit.
//
// Usage: drifty-permission-bubble --app <path/to/Drifty.app> [--locale <tag>] [--widen]
// Exit codes: 0 finished, 64 bad arguments, 69 unsupported macOS.

func fail(_ message: String, code: Int32) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(code)
}

func value(after flag: String) -> String? {
    let arguments = CommandLine.arguments
    guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else { return nil }
    let value = arguments[index + 1]
    return value.isEmpty || value.hasPrefix("--") ? nil : value
}

var isDirectory: ObjCBool = false
guard let appPath = value(after: "--app"), appPath.lowercased().hasSuffix(".app"),
      FileManager.default.fileExists(atPath: appPath, isDirectory: &isDirectory), isDirectory.boolValue else {
    fail("usage: drifty-permission-bubble --app <path.app> [--locale <tag>] [--widen]", code: 64)
}
guard #available(macOS 27.3, *) else { fail("the permission bubble needs macOS 27.3 or later", code: 69) }

App.bundlePath = appPath
GuideSession.text = GuideText.table(for: value(after: "--locale"))
GuideSession.widening = CommandLine.arguments.contains("--widen")

let application = NSApplication.shared
application.setActivationPolicy(.accessory)

// Drifty keeps the write end of stdin; end-of-file means it is gone or done.
FileHandle.standardInput.readabilityHandler = { handle in
    if handle.availableData.isEmpty {
        handle.readabilityHandler = nil
        DispatchQueue.main.async { exit(0) }
    }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 15 * 60) { exit(0) }

// The guide identifies itself in the window list by one of its own windows.
let seed = NSWindow(contentRect: CGRect(x: 0, y: 0, width: 1, height: 1), styleMask: .borderless, backing: .buffered, defer: false)
seed.alphaValue = 0
seed.ignoresMouseEvents = true
seed.orderFrontRegardless()
PermissionsWindow.shared = seed

let pane = "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Accessibility"
NSWorkspace.shared.open(URL(string: pane)!)
PermissionGuide.begin(.accessibility)
application.run()
