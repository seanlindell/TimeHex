import Foundation
import SafariServices

/// The native half of the TimeHex Safari web extension.
///
/// Safari loads a web extension from an app extension, and the app extension
/// needs a principal class even though this web extension never sends a native
/// message (`browser.runtime.sendNativeMessage`): everything it does goes
/// through the web extension APIs and the TimeHex server. The web extension
/// itself is the Safari build of `extension/` in the repository, copied in by
/// `Scripts/embed-web-extension.sh`.
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        context.completeRequest(returningItems: [], completionHandler: nil)
    }
}
