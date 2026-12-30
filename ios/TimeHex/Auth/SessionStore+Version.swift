//
//  SessionStore+Version.swift
//  TimeHex
//

import Foundation

/// Whether the app and the server it is pointed at still fit
/// (`ServerCompatibility.swift`).
extension SessionStore {
    /// Why nothing but the update screen may show; nil while they fit, or
    /// while nobody could say.
    var versionMismatch: VersionMismatch? {
        serverVersion?.mismatch
    }

    /// Asks the server for its version: when the app comes forward, when a
    /// connection returns, and when the server changes.
    ///
    /// A read that fails changes nothing. It doesn't keep anyone out, since
    /// being offline says nothing about the server's version, and it doesn't
    /// lift a mismatch the last answer established.
    func checkServerVersion() async {
        let client = client
        guard let version = try? await client.serverVersion(), client === self.client else { return }
        serverVersion = version
    }

    /// Asked before credentials are sent, in case the check at launch hasn't
    /// answered yet.
    func fitsServer() async -> Bool {
        if serverVersion == nil {
            await checkServerVersion()
        }
        return versionMismatch == nil
    }
}
