//
//  SessionStoreSupport.swift
//  TimeHex
//

import Foundation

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
