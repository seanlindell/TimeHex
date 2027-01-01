import SafariServices
import SwiftUI

/// The Settings section for the TimeHex Safari extension, which ships inside
/// this app (the `TimeHexSafari` target, built from `extension/` in the
/// repository).
///
/// Safari keeps a new extension off until the person turns it on, and this one
/// also needs access to every website before its triggers can see which site
/// a tab is on. From iOS 26.2 the app can read whether it is on and open its
/// page in Settings; before that it can only say where the switch is.
struct SafariExtensionSection: View {
    @Environment(\.scenePhase) private var scenePhase
    @State private var isEnabled: Bool?

    /// The extension's bundle identifier. `Config/TimeHex.xcconfig` derives it
    /// from the app's (`TIMEHEX_SAFARI_EXTENSION_BUNDLE_ID`), so the two cannot
    /// drift apart.
    private static var extensionIdentifier: String {
        (Bundle.main.bundleIdentifier ?? "") + ".safari"
    }

    var body: some View {
        Section {
            if #available(iOS 26.2, *) {
                Button {
                    SFSafariSettings.openExtensionsSettings(forIdentifiers: [Self.extensionIdentifier]) { _ in }
                } label: {
                    LabeledContent("Safari extension", value: statusText)
                }
                .tint(Theme.Colors.highlighted)
                // Coming back from Settings is the moment the answer changes.
                .task(id: scenePhase) {
                    guard scenePhase == .active else { return }
                    isEnabled = try? await SFSafariExtensionManager.stateOfExtension(
                        withIdentifier: Self.extensionIdentifier
                    ).isEnabled
                }
            } else {
                // This app cannot tell whether it is on, only where the switch is.
                LabeledContent("Safari extension", value: "In Settings")
            }
        } header: {
            SectionHeading(title: "Browser")
        } footer: {
            SectionFooter {
                Text(
                    "Shows your timer and goals in Safari, and runs triggers that start timers or redirect tabs as you browse. "
                        + "Turn it on in Settings › Apps › Safari › Extensions › TimeHex, allow it on every website, "
                        + "then sign it in from its settings page in Safari."
                )
            }
        }
    }

    private var statusText: String {
        switch isEnabled {
        case .some(true): "On"
        case .some(false): "Off"
        case .none: "Settings"
        }
    }
}
