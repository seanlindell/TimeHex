import AppKit
import SafariServices
import SwiftUI

/// Whether the extension is on in Safari, and the button that opens its
/// settings there.
struct SafariExtensionStatusView: View {
    @State private var isEnabled: Bool?
    @State private var couldNotOpenSafari = false

    /// The extension's bundle identifier. `Config/TimeHex.xcconfig` derives it
    /// from the app's (`TIMEHEX_SAFARI_EXTENSION_BUNDLE_ID`).
    private static var extensionIdentifier: String {
        (Bundle.main.bundleIdentifier ?? "") + ".safari"
    }

    var body: some View {
        VStack(spacing: 16) {
            Image(nsImage: NSApplication.shared.applicationIconImage)
                .resizable()
                .frame(width: 96, height: 96)
                .accessibilityHidden(true)

            Text("TimeHex for Safari")
                .font(.title2.weight(.semibold))

            Text(statusText)
                .multilineTextAlignment(.center)

            Text(
                "Allow TimeHex on every website, so its triggers can see which site a tab is on, "
                    + "then sign it in to your TimeHex server from its settings page in Safari."
            )
            .font(.callout)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)

            Button("Open Safari Extension Settings…") {
                Task { await openSafariSettings() }
            }
            .keyboardShortcut(.defaultAction)

            if couldNotOpenSafari {
                Text("Safari couldn’t open its settings. In Safari, choose Safari › Settings, then Extensions.")
                    .font(.callout)
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
            }
        }
        .padding(32)
        .frame(width: 440)
        // Safari's settings are another app, so coming back to this one is
        // the moment the answer may have changed.
        .task {
            await refresh()
            for await _ in NotificationCenter.default.notifications(named: NSApplication.didBecomeActiveNotification) {
                await refresh()
            }
        }
    }

    private var statusText: String {
        switch isEnabled {
        case .some(true): "The TimeHex extension is on in Safari."
        case .some(false): "The TimeHex extension is off. Turn it on in Safari’s Extensions settings."
        case .none: "Turn the TimeHex extension on in Safari’s Extensions settings."
        }
    }

    private func refresh() async {
        isEnabled = try? await SFSafariExtensionManager.stateOfSafariExtension(withIdentifier: Self.extensionIdentifier).isEnabled
    }

    private func openSafariSettings() async {
        do {
            try await SFSafariApplication.showPreferencesForExtension(withIdentifier: Self.extensionIdentifier)
            couldNotOpenSafari = false
        } catch {
            couldNotOpenSafari = true
        }
    }
}
