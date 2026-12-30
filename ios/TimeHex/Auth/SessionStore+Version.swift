//
//  SessionStore+Version.swift
//  TimeHex
//

import Foundation

/// What one server has said its version is. Checks can overlap, and an answer
/// asked for earlier never replaces one asked for later.
struct ServerVersionReads {
    private(set) var latest: ServerAPIVersion?
    private var started = 0
    private var answered = 0

    mutating func start() -> Int {
        started += 1
        return started
    }

    mutating func finish(_ read: Int, with version: ServerAPIVersion) {
        guard read > answered else { return }
        answered = read
        latest = version
    }
}

/// Whether the app and the server it is pointed at still fit
/// (`ServerCompatibility.swift`).
extension SessionStore {
    /// Why nothing but the update screen may show; nil while they fit, or
    /// while nobody could say.
    var versionMismatch: VersionMismatch? {
        versionReads.latest?.mismatch
    }

    /// Asks the server for its version: when the app comes forward, when a
    /// connection returns, and when the server changes.
    ///
    /// A read that fails changes nothing. It doesn't keep anyone out, since
    /// being offline says nothing about the server's version, and it doesn't
    /// lift a mismatch the last answer established.
    func checkServerVersion() async {
        let client = client
        let read = versionReads.start()
        guard let version = try? await client.serverVersion(), client === self.client else { return }
        versionReads.finish(read, with: version)
    }

    /// Asked before credentials are sent, in case the check at launch hasn't
    /// answered yet.
    func fitsServer() async -> Bool {
        if versionReads.latest == nil {
            await checkServerVersion()
        }
        return versionMismatch == nil
    }
}
