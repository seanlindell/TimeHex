import SwiftUI

/// The Mac app that carries the TimeHex Safari extension.
///
/// Safari on the Mac installs a web extension from an app, so this app exists
/// to deliver `TimeHexSafariMac` and to say how to turn it on. Everything the
/// extension does happens in Safari; the app itself keeps no account.
@main
struct TimeHexMacApp: App {
    var body: some Scene {
        Window("TimeHex for Safari", id: "main") {
            SafariExtensionStatusView()
        }
        .windowResizability(.contentSize)
    }
}
