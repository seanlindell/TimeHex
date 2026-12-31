//
//  WatchLink.swift
//  TimeHex
//

import Foundation

/// What the iPhone and the watch say to each other over WatchConnectivity,
/// which carries property lists only.
///
/// The watch has no sign-in screen. It asks the iPhone for the iPhone's own
/// device token, and from then on talks to the server by itself.
///
/// The token travels only in a live reply, which the system never stores. What
/// the iPhone leaves behind for the watch to find later (the application
/// context, which sits in a file on both devices) says *who* is signed in, and
/// nothing that could be used to sign in.
nonisolated enum WatchLink {
    /// What the watch asks the iPhone.
    enum Request: String, Sendable {
        /// The token and the server; answered with a `Reply`.
        case credentials
        /// No answer wanted: the watch changed the timer, so the iPhone's Live
        /// Activity and widgets are out of date.
        case flowChanged

        private static let key = "request"

        var message: [String: Any] {
            [Self.key: rawValue]
        }

        init?(message: [String: Any]) {
            guard let raw = message[Self.key] as? String else { return nil }
            self.init(rawValue: raw)
        }
    }

    struct Credentials: Codable, Equatable, Sendable {
        let token: DeviceToken
        /// The address itself: `DeviceToken.server` is lower-cased for
        /// comparing, and a path on a self-hosted server may not survive that.
        let serverURL: URL
    }

    /// Who is signed in on the iPhone, as of `sentAt`.
    struct SignIn: Equatable, Sendable {
        /// `DeviceToken.owner`, which isn't secret. Nil when nobody is.
        let owner: String?
        /// By the iPhone's clock, like every `sentAt`, so the watch can tell
        /// which of two messages is the later one whatever order they arrive in.
        let sentAt: Date
    }

    /// The answer to `Request.credentials`.
    struct Reply: Equatable, Sendable {
        /// Nil when nobody is signed in on the iPhone.
        let credentials: Credentials?
        let sentAt: Date
    }
}

nonisolated extension WatchLink.SignIn {
    private static let ownerKey = "owner"
    private static let sentAtKey = "sentAt"

    var context: [String: Any] {
        var context: [String: Any] = [Self.sentAtKey: sentAt.timeIntervalSince1970]
        context[Self.ownerKey] = owner
        return context
    }

    /// Nil for the empty context of an iPhone that never sent one.
    init?(context: [String: Any]) {
        guard let sentAt = context[Self.sentAtKey] as? Double else { return nil }
        self.init(owner: context[Self.ownerKey] as? String, sentAt: Date(timeIntervalSince1970: sentAt))
    }
}

nonisolated extension WatchLink.Reply {
    private static let credentialsKey = "credentials"
    private static let sentAtKey = "sentAt"

    var message: [String: Any] {
        var message: [String: Any] = [Self.sentAtKey: sentAt.timeIntervalSince1970]
        message[Self.credentialsKey] = credentials.flatMap { try? JSONEncoder().encode($0) }
        return message
    }

    /// Nil when the answer can't be read, which is not the same as "signed out".
    init?(message: [String: Any]) {
        guard let sentAt = message[Self.sentAtKey] as? Double else { return nil }
        var credentials: WatchLink.Credentials?
        if let data = message[Self.credentialsKey] as? Data {
            guard let decoded = try? JSONDecoder().decode(WatchLink.Credentials.self, from: data) else { return nil }
            credentials = decoded
        }
        self.init(credentials: credentials, sentAt: Date(timeIntervalSince1970: sentAt))
    }
}

nonisolated extension WatchLink.Credentials {
    /// The iPhone's current sign-in, or nil when nobody is signed in.
    init?(tokenStore: any DeviceTokenStoring, environment: APIEnvironment) {
        guard let token = tokenStore.token(for: environment) else { return nil }
        self.init(
            token: DeviceToken(key: token.key, apiKeyId: token.apiKeyId, server: environment.credentialScope),
            serverURL: environment.baseURL
        )
    }
}
