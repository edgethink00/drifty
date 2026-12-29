#if os(macOS)
import AppKit
import Foundation

@available(macOS 13.0, *)
public struct PermissionFlowConfiguration: Sendable {
    /// Apps that should already appear in the floating panel.
    public var requiredAppURLs: [URL]

    /// When enabled, tracking can prompt for Accessibility access so AX-based
    /// window observation becomes available immediately.
    public var promptForAccessibilityTrust: Bool

    /// Optional locale identifier injected into the floating panel's SwiftUI
    /// environment to override localization.
    public var localeIdentifier: String?

    /// Drifty patch: override the legacy drag title for panes with two lists.
    public var panelTitleTemplate: String?

    public init(
        requiredAppURLs: [URL] = [],
        promptForAccessibilityTrust: Bool = false,
        localeIdentifier: String? = nil,
        panelTitleTemplate: String? = nil
    ) {
        self.requiredAppURLs = requiredAppURLs
        self.promptForAccessibilityTrust = promptForAccessibilityTrust
        self.localeIdentifier = localeIdentifier
        self.panelTitleTemplate = panelTitleTemplate
    }
}
#endif
