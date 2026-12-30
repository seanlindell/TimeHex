//
//  ServerCompatibility.swift
//  TimeHex
//

import Foundation

/// The app's side of the version check. The server's side, and the rules for
/// both, are at the top of `shared/api/changelog.ts`; read them before
/// changing either number.
nonisolated enum AppAPIVersion {
    /// The newest API version this app was written against. Raise it once the
    /// app has stopped using everything deprecated up to that version: a
    /// server that has removed those things goes by this number.
    static let builtFor = 6

    /// The oldest server this app still works with. Raise it only when the app
    /// can't do without something a later version added.
    ///
    /// 1, because the app counts on the server to check what it sends with an
    /// edit (`expectedTags`, `expectedFlowId`, …). A server from before
    /// versioning may ignore those and overwrite another device's change.
    /// Everything later versions added (`authorizationCode`, `ClockFormat`, `NativeConnect`)
    /// the app does without.
    static let oldestServer = 1
}

/// `GET /api/version`: the two numbers a server publishes.
nonisolated struct ServerAPIVersion: Decodable, Equatable, Sendable {
    let version: Int
    /// The oldest version an app may have been built for and still work there.
    let minimumClient: Int

    enum CodingKeys: String, CodingKey {
        case version = "ApiVersion"
        case minimumClient = "MinimumClientApiVersion"
    }

    /// A TimeHex server without the endpoint.
    static let beforeVersioning = ServerAPIVersion(version: 0, minimumClient: 0)

    /// Why this app and that server don't fit, or nil when they do.
    var mismatch: VersionMismatch? {
        if AppAPIVersion.builtFor < minimumClient {
            return .appTooOld
        }
        return version < AppAPIVersion.oldestServer ? .serverTooOld(version: version) : nil
    }
}

nonisolated enum VersionMismatch: Equatable, Sendable {
    case serverTooOld(version: Int)
    case appTooOld

    var title: String {
        switch self {
        case .serverTooOld: "This server needs an update"
        case .appTooOld: "Update TimeHex"
        }
    }

    func message(server: String) -> String {
        switch self {
        case let .serverTooOld(version):
            let has = version == 0 ? "is older than that" : "has version \(version)"
            return """
            This app needs a TimeHex server with API version \(AppAPIVersion.oldestServer) or later, \
            and \(server) \(has). Whoever runs it needs to update it.
            """
        case .appTooOld:
            return "\(server) no longer works with this version of the app. Update TimeHex from the App Store."
        }
    }
}

extension APIClient {
    /// The server's API version.
    ///
    /// Throws when it can't be told, which callers treat as no answer at all:
    /// a check that failed never keeps anyone out of the app.
    func serverVersion() async throws -> ServerAPIVersion {
        do {
            return try await get("version", retryPolicy: RetryPolicy.none, authenticated: false)
        } catch APIError.http(status: 404, _) {
            // A server from before versioning, or a proxy whose TimeHex is
            // restarting. Only the first also answers this.
            _ = try await get("auth/signup", retryPolicy: RetryPolicy.none, authenticated: false, as: SignupAvailability.self)
            return .beforeVersioning
        }
    }
}
