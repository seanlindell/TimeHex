//
//  FlowPushRegistration.swift
//  TimeHex
//

import Foundation

/// What this device last told its server about push, kept in the App Group.
///
/// The server forgets a device's tokens with its API key, so a registration is
/// filed under the sign-in that made it (`DeviceToken.owner`), and one made
/// under another sign-in counts for nothing.
nonisolated struct FlowPushRegistration: Codable, Equatable, Sendable {
    /// Whose registration it is. Nil after a sign-out, which is worth writing
    /// down: a missing record can also mean storage that can't be read yet.
    var owner: String?
    /// Whether the server is set up to push to this app.
    var isOffered = false
    /// The tokens the server has, in hexadecimal. One it couldn't be told to
    /// forget stays here until it has been.
    var startToken: String?
    var updateToken: String?
    /// When the server last said whether it pushes, and was last given both
    /// tokens. It may drop one that Apple refused, without the app hearing.
    var confirmedAt: Date = .distantPast

    /// How long the server's word is taken before asking again.
    static let lifetime: TimeInterval = 6 * 60 * 60

    func isExpired(asOf now: Date) -> Bool {
        // A date in the future means the clock was moved back.
        !(0 ..< Self.lifetime).contains(now.timeIntervalSince(confirmedAt))
    }
}

nonisolated struct FlowPushRegistrationStore: @unchecked Sendable {
    private static let key = "timehex.flowPushRegistration"

    private let defaults: UserDefaults
    private let currentOwner: @Sendable () -> String?

    init(
        defaults: UserDefaults = AppGroup.defaults,
        currentOwner: @escaping @Sendable () -> String? = { KeychainDeviceTokenStore().load()?.owner }
    ) {
        self.defaults = defaults
        self.currentOwner = currentOwner
    }

    func load() -> FlowPushRegistration? {
        defaults.data(forKey: Self.key).flatMap { try? JSONDecoder().decode(FlowPushRegistration.self, from: $0) }
    }

    func save(_ registration: FlowPushRegistration) {
        guard let data = try? JSONEncoder().encode(registration) else { return }
        defaults.set(data, forKey: Self.key)
    }

    func isCurrent(_ owner: String) -> Bool {
        owner == currentOwner()
    }

    func markSignedOut() {
        save(FlowPushRegistration())
    }

    /// Whether the server will tell the activity holding `token` about the
    /// next change. False on a server that doesn't push.
    func covers(_ token: Data?) -> Bool {
        guard let token, let registration = load(), let owner = registration.owner else { return false }
        return registration.isOffered && registration.updateToken == token.hexadecimal && isCurrent(owner)
    }
}

nonisolated extension Data {
    var hexadecimal: String {
        map { String(format: "%02x", $0) }.joined()
    }
}
