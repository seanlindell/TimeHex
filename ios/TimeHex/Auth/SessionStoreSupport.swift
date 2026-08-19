//
//  SessionStoreSupport.swift
//  TimeHex
//

import Foundation
#if canImport(UIKit)
    import UIKit
#endif

/// Lets `APIClient` call back into the session without the two having to be
/// constructed in a cycle: the client is built first with a relay, and the
/// session installs its handler immediately afterwards.
final nonisolated class UnauthorizedRelay: @unchecked Sendable {
    private let lock = NSLock()
    private var handler: (@Sendable () async -> Void)?

    func setHandler(_ handler: @escaping @Sendable () async -> Void) {
        lock.withLock { self.handler = handler }
    }

    func fire() async {
        let handler = lock.withLock { self.handler }
        await handler?()
    }
}

nonisolated enum SignupValidation {
    static func error(
        username: String,
        email: String,
        password: String,
        passwordConfirmation: String
    ) -> String? {
        guard !username.isEmpty else { return "Enter your name." }

        let emailPattern = #"^[^@\s]+@[^@\s]+\.[^@\s]+$"#
        guard email.range(of: emailPattern, options: .regularExpression) != nil else {
            return "Enter a valid email address."
        }

        guard password.count >= 8 else { return "Use at least 8 characters for your password." }
        guard password == passwordConfirmation else { return "Passwords don't match." }
        return nil
    }
}

/// Pulls the verification token out of whatever the user hands the app: the
/// `/verifyemail?token=…` universal link, the same link pasted as text (which is
/// how simulator testing works, since localhost can't be an Associated Domain),
/// or the bare token.
nonisolated enum EmailVerificationLink {
    static func token(from input: String) -> String? {
        let input = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !input.isEmpty else { return nil }

        if let components = URLComponents(string: input) {
            if let token = components.queryItems?.first(where: { $0.name == "token" })?.value,
               !token.isEmpty {
                return token
            }
            // A URL that carries no token carries nothing useful; treating it
            // as a bare token would post the whole link as one.
            if components.scheme != nil || components.host != nil {
                return nil
            }
        }

        return input
    }
}

@MainActor
extension SessionStore {
    /// Entry point for the universal link in a verification email. Anything
    /// else the app is asked to open is not ours to act on.
    func handleIncomingURL(_ url: URL) async {
        guard url.path == "/verifyemail" else { return }
        await completeEmailVerification(from: url.absoluteString)
    }
}

/// Label a minted device token is filed under in the account's API-key list.
nonisolated enum DeviceName {
    static var current: String {
        #if canImport(UIKit)
            let name = UIDevice.current.name.trimmingCharacters(in: .whitespacesAndNewlines)
            return name.isEmpty ? "iPhone" : name
        #else
            return "iOS device"
        #endif
    }
}

extension SessionStore {
    enum State: Equatable {
        /// Reading the Keychain at launch. Brief, but it must not flash the
        /// sign-in screen at an already-signed-in user.
        case restoring
        case signedOut
        /// A native email/password signup has a stored device token, but the
        /// user is still on the optional verification step.
        case awaitingEmailVerification(email: String)
        case signedIn
    }

    enum SignupAvailabilityState: Equatable {
        case checking
        case enabled
        case disabled
        /// The POST is still authoritative; this only means the advisory GET
        /// could not be reached.
        case unavailable
    }
}
