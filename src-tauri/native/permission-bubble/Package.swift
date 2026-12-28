// swift-tools-version: 5.10
// Drifty's macOS 27.3 permission bubble. GPL-3.0; see README.md.

import PackageDescription

let package = Package(
    name: "DriftyPermissionBubble",
    platforms: [.macOS(.v13)],
    products: [.executable(name: "drifty-permission-bubble", targets: ["DriftyPermissionBubble"])],
    targets: [.executableTarget(name: "DriftyPermissionBubble")]
)
