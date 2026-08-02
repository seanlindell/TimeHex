//
//  SessionStore.swift
//  TimeHex
//

import Foundation
import Observation
#if canImport(UIKit)
    import UIKit
#endif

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

    private(set) var state: State = .restoring
    /// Set when a sign-in attempt fails, for display on the sign-in screen.
    private(set) var signInError: String?
    private(set) var isSigningIn = false
    private(set) var signupAvailability: SignupAvailabilityState = .checking
    private(set) var signupError: String?
    private(set) var isSigningUp = false
    private(set) var verificationError: String?
    private(set) var verificationNotice: String?
    /// Changes after each successful verification so views can react without
    /// coupling account state to user-facing copy.
    private(set) var emailVerificationRevision = 0
    private(set) var isVerifyingEmail = false
    private(set) var isResendingVerification = false

    let client: APIClient

    private let tokenStore: any DeviceTokenStoring
    private let relay = UnauthorizedRelay()
    private var lastCompletedVerificationToken: String?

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

    func loadSignupAvailability() async {
        signupAvailability = .checking
        do {
            let availability = try await client.signupAvailability()
            signupAvailability = availability.enabled ? .enabled : .disabled
        } catch {
            // Do not turn a transient status-check failure into a false claim
            // that signup is disabled. The POST still enforces the flag.
            signupAvailability = .unavailable
        }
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

    // MARK: - Signup

    func signUp(
        username: String,
        email: String,
        password: String,
        passwordConfirmation: String
    ) async {
        guard !isSigningUp else { return }

        let username = username.trimmingCharacters(in: .whitespacesAndNewlines)
        let email = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        if let validationError = SignupValidation.error(
            username: username,
            email: email,
            password: password,
            passwordConfirmation: passwordConfirmation
        ) {
            signupError = validationError
            return
        }

        isSigningUp = true
        signupError = nil
        defer { isSigningUp = false }

        do {
            let result = try await client.signUp(
                username: username,
                email: email,
                password: password,
                timezone: TimeZone.current.identifier,
                deviceName: Self.deviceName
            )

            guard result.success, let newKey = result.responseObject else {
                if result.isRateLimited {
                    signupError = "Too many accounts have been created from this network. Please try again later."
                } else {
                    // `Message` is developer-facing and may be reworded. Ask
                    // the capability endpoint whether the rejection came from
                    // the signup gate instead of coupling UI state to that text.
                    let availability = try? await client.signupAvailability()
                    if let availability {
                        signupAvailability = availability.enabled ? .enabled : .disabled
                    }

                    signupError = availability?.enabled == false
                        ? "TimeHex isn't accepting new accounts right now."
                        : result.message
                }
                return
            }

            try tokenStore.save(DeviceToken(key: newKey.key, apiKeyId: newKey.id))
            verificationError = nil
            verificationNotice = "We sent a verification link to \(email)."
            state = .awaitingEmailVerification(email: email)
        } catch let error as APIError {
            signupError = error.userMessage
        } catch {
            signupError = "Couldn't create your account. Please try again."
        }
    }

    func resetSignup() {
        signupError = nil
        signInError = nil
        verificationError = nil
        verificationNotice = nil
    }

    // MARK: - Email verification

    func resendVerificationEmail() async {
        isResendingVerification = true
        verificationError = nil
        verificationNotice = nil
        defer { isResendingVerification = false }

        do {
            let result = try await client.startEmailVerification()
            if result.success {
                verificationNotice = "A new verification email is on its way."
            } else {
                verificationError = result.isRateLimited
                    ? "Too many requests. Please wait before sending another email."
                    : (result.responseObject ?? "Couldn't send another email. Please try again.")
            }
        } catch let error as APIError {
            verificationError = error.userMessage
        } catch {
            verificationError = "Couldn't send another email. Please try again."
        }
    }

    func completeEmailVerification(from input: String) async {
        guard let token = Self.verificationToken(from: input) else {
            verificationError = "Paste the verification link or token from your email."
            return
        }
        guard !isVerifyingEmail, token != lastCompletedVerificationToken else { return }

        isVerifyingEmail = true
        verificationError = nil
        verificationNotice = nil
        defer { isVerifyingEmail = false }

        do {
            let result = try await client.completeEmailVerification(token: token)
            guard result.success else {
                verificationError = result.message
                return
            }

            verificationNotice = "Your email has been verified."
            emailVerificationRevision &+= 1
            lastCompletedVerificationToken = token
            state = tokenStore.load() == nil ? .signedOut : .signedIn
        } catch let error as APIError {
            verificationError = error.userMessage
        } catch {
            verificationError = "Couldn't verify your email. Please try again."
        }
    }

    func handleIncomingURL(_ url: URL) async {
        guard url.path == "/verifyemail" else { return }
        await completeEmailVerification(from: url.absoluteString)
    }

    private static func verificationToken(from input: String) -> String? {
        let input = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !input.isEmpty else { return nil }

        if let components = URLComponents(string: input) {
            if let token = components.queryItems?.first(where: { $0.name == "token" })?.value,
               !token.isEmpty {
                return token
            }
            if components.scheme != nil || components.host != nil {
                return nil
            }
        }

        return input
    }

    private func performSignIn(
        checkSignupAvailabilityOnFailure: Bool = false,
        _ request: @escaping () async throws -> ActionResult<NewApiKey>
    ) async {
        guard !isSigningIn else { return }

        isSigningIn = true
        signInError = nil
        verificationNotice = nil
        defer { isSigningIn = false }

        do {
            let result = try await request()

            guard result.success, let newKey = result.responseObject else {
                // Throttling arrives as a domain failure, not HTTP 429, and the
                // raw message is developer-facing.
                if result.isRateLimited {
                    signInError = "Too many attempts. Wait a minute and try again."
                } else if checkSignupAvailabilityOnFailure {
                    let availability = try? await client.signupAvailability()
                    if let availability {
                        signupAvailability = availability.enabled ? .enabled : .disabled
                    }
                    signInError = availability?.enabled == false
                        ? "TimeHex isn't accepting new accounts right now."
                        : result.message
                } else {
                    signInError = result.message
                }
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
        signupError = nil
        verificationError = nil
        verificationNotice = nil
        lastCompletedVerificationToken = nil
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

extension SessionStore {
    func continueWithoutVerification() {
        verificationError = nil
        verificationNotice = nil
        state = .signedIn
    }

    func clearVerificationFeedback() {
        verificationError = nil
        verificationNotice = nil
    }

    /// Completes Sign in with Apple. `rawNonce` is the *unhashed* nonce — the
    /// server hashes it itself to compare against the identity token's claim,
    /// while Apple was given the SHA-256 of the same value.
    func signInWithApple(identityToken: String, rawNonce: String, fullName: String?) async {
        await performAppleSignIn(
            identityToken: identityToken,
            rawNonce: rawNonce,
            fullName: fullName,
            isSignup: false
        )
    }

    func signUpWithApple(identityToken: String, rawNonce: String, fullName: String?) async {
        await performAppleSignIn(
            identityToken: identityToken,
            rawNonce: rawNonce,
            fullName: fullName,
            isSignup: true
        )
    }

    private func performAppleSignIn(
        identityToken: String,
        rawNonce: String,
        fullName: String?,
        isSignup: Bool
    ) async {
        await performSignIn(checkSignupAvailabilityOnFailure: isSignup) {
            try await self.client.signInWithApple(
                identityToken: identityToken,
                nonce: rawNonce,
                fullName: fullName,
                timezone: TimeZone.current.identifier,
                deviceName: Self.deviceName
            )
        }
    }
}
