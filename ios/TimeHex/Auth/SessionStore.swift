//
//  SessionStore.swift
//  TimeHex
//

import Foundation
import Observation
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

/// Owns authentication state for the whole app.
///
/// The device token is the only thing that persists; everything else is derived
/// at launch. There is no refresh-token dance — the token is long-lived and
/// stays valid until it is revoked from this device or from account settings.
@MainActor
@Observable
final class SessionStore {
    enum State: Equatable {
        /// Reading the Keychain at launch. Brief, but it must not flash the
        /// sign-in screen at an already-signed-in user.
        case restoring
        case signedOut
        case signedIn
    }

    private(set) var state: State = .restoring
    /// Set when a sign-in attempt fails, for display on the sign-in screen.
    private(set) var signInError: String?
    private(set) var isSigningIn = false

    let client: APIClient

    private let tokenStore: any DeviceTokenStoring
    private let relay = UnauthorizedRelay()

    /// - Parameter session: injected so tests can supply a `URLProtocol`-stubbed
    ///   session; production uses the shared one.
    init(
        tokenStore: any DeviceTokenStoring = KeychainDeviceTokenStore(),
        environment: APIEnvironment = .default,
        session: URLSession = .shared
    ) {
        self.tokenStore = tokenStore

        let relay = relay
        client = APIClient(
            environment: environment,
            session: session,
            tokenProvider: { tokenStore.load()?.key },
            onUnauthorized: { await relay.fire() }
        )

        // A 401 means the stored token is dead — there is nothing to revoke, so
        // drop it locally rather than calling the server.
        relay.setHandler { [weak self] in
            await self?.discardCredentials()
        }
    }

    // MARK: - Lifecycle

    /// Resolves launch-time auth state from the Keychain.
    ///
    /// Deliberately does *not* validate the token against the server: that would
    /// put a network round-trip on the launch path, and the first real request
    /// will surface a revoked token as a 401 anyway.
    func restore() {
        state = tokenStore.load() == nil ? .signedOut : .signedIn
    }

    // MARK: - Sign in

    func signIn(email: String, password: String) async {
        let email = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !email.isEmpty, !password.isEmpty else {
            signInError = "Enter your email and password."
            return
        }

        await performSignIn {
            try await self.client.createDeviceToken(email: email, password: password, deviceName: Self.deviceName)
        }
    }

    /// Completes Sign in with Apple. `rawNonce` is the *unhashed* nonce — the
    /// server hashes it itself to compare against the identity token's claim,
    /// while Apple was given the SHA-256 of the same value.
    func signInWithApple(identityToken: String, rawNonce: String, fullName: String?) async {
        await performSignIn {
            try await self.client.signInWithApple(
                identityToken: identityToken,
                nonce: rawNonce,
                fullName: fullName,
                deviceName: Self.deviceName
            )
        }
    }

    private func performSignIn(_ request: @escaping () async throws -> ActionResult<NewApiKey>) async {
        isSigningIn = true
        signInError = nil
        defer { isSigningIn = false }

        do {
            let result = try await request()

            guard result.success, let newKey = result.responseObject else {
                // Throttling arrives as a domain failure, not HTTP 429, and the
                // raw message is developer-facing.
                signInError = result.isRateLimited
                    ? "Too many attempts. Wait a minute and try again."
                    : result.message
                return
            }

            try tokenStore.save(DeviceToken(key: newKey.key, apiKeyId: newKey.id))
            signInError = nil
            state = .signedIn
        } catch let error as APIError {
            signInError = error.userMessage
        } catch {
            signInError = "Couldn't sign in. Please try again."
        }
    }

    // MARK: - Sign out

    /// Revokes the token server-side, then clears it locally.
    ///
    /// The local clear happens even if the revoke call fails — otherwise a user
    /// who is offline, or whose token was already revoked elsewhere, would be
    /// stuck signed in on the device.
    func signOut() async {
        if let token = tokenStore.load() {
            _ = try? await client.deleteApiKey(id: token.apiKeyId)
        }
        await discardCredentials()
    }

    private func discardCredentials() async {
        try? tokenStore.clear()
        signInError = nil
        state = .signedOut
    }

    /// Label the token is filed under in the account's API-key list.
    private static var deviceName: String {
        #if canImport(UIKit)
            let name = UIDevice.current.name.trimmingCharacters(in: .whitespacesAndNewlines)
            return name.isEmpty ? "iPhone" : name
        #else
            return "iOS device"
        #endif
    }
}
