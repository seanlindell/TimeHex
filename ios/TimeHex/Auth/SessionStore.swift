//
//  SessionStore.swift
//  TimeHex
//

import Foundation
import Observation

/// Owns authentication state for the whole app.
///
/// The device token is the only thing that persists; everything else is derived
/// at launch. There is no refresh-token dance — the token is long-lived and
/// stays valid until it is revoked from this device or from account settings.
@MainActor
@Observable
final class SessionStore {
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

    /// Rebuilt, never mutated, by `changeServer(to:)`.
    private(set) var client: APIClient

    /// Which server `client` talks to. On screen in both places you can sign
    /// in, so nobody has to guess whose data they are looking at.
    private(set) var environment: APIEnvironment

    private let tokenStore: any DeviceTokenStoring
    private let session: URLSession
    /// Injected so tests get their own defaults suite, not the App Group.
    private let serverSelection: ServerSelection
    /// Belongs to whichever client is current; see `changeServer(to:)`.
    private var relay: UnauthorizedRelay
    private var lastCompletedVerificationToken: String?

    /// - Parameter session: injected so tests can supply a `URLProtocol`-stubbed
    ///   session; production uses the shared one.
    init(
        tokenStore: any DeviceTokenStoring = KeychainDeviceTokenStore(),
        environment: APIEnvironment = .default,
        session: URLSession = .shared,
        serverSelection: ServerSelection = ServerSelection()
    ) {
        self.tokenStore = tokenStore
        self.session = session
        self.serverSelection = serverSelection
        self.environment = environment

        // Captured locally: `self` is off limits until every property is set.
        let relay = UnauthorizedRelay()
        self.relay = relay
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

    // MARK: - Server

    /// Points the app at a different TimeHex instance.
    ///
    /// Always signs out, and not out of caution: the device token was minted by
    /// the *old* server and means nothing to the new one. Revoking it needs the
    /// old client, and the client and its relay are both replaced here, so work
    /// still in flight against the old server can no longer touch this session
    /// — see the identity checks in `performSignIn` and `signUp`.
    func changeServer(to environment: APIEnvironment) async {
        // Someone who types the default address into the picker means "use the
        // default", so collapse the two spellings before comparing — otherwise
        // this would sign them out to arrive where they already were.
        let target: APIEnvironment = environment.baseURL == APIEnvironment.builtIn.baseURL
            ? .builtIn
            : environment
        guard target != self.environment else { return }

        // Revoke on the way out, while `client` still points at the server that
        // minted the token — afterwards there is nothing that could.
        if let token = tokenStore.load() {
            _ = try? await client.deleteApiKey(id: token.apiKeyId)
        }

        // No `await` from here to `state = .signedOut`: that line puts an
        // interactive sign-in screen on the display, and a suspension part-way
        // through the repoint would let a sign-in started in that window post
        // the password to the server being left.
        discardCredentialsLocally()
        if case let .custom(url) = target {
            serverSelection.select(url)
        } else {
            serverSelection.clear()
        }
        self.environment = target
        relay.setHandler {} // the outgoing client's 401s no longer mean anything
        let relay = UnauthorizedRelay()
        self.relay = relay
        relay.setHandler { [weak self] in await self?.discardCredentials() }
        client = APIClient(
            environment: target,
            session: session,
            tokenProvider: { [tokenStore] in tokenStore.load()?.key },
            onUnauthorized: { await relay.fire() }
        )
        state = .signedOut

        // Safe to suspend again; these still show the old account's day.
        await TrackingSync.signOut()

        // The new server has its own answer, and it gates the signup button.
        signupAvailability = .checking
        await loadSignupAvailability()
    }

    // MARK: - Sign in

    func signIn(email: String, password: String) async {
        let email = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !email.isEmpty, !password.isEmpty else {
            signInError = "Enter your email and password."
            return
        }

        await performSignIn {
            try await self.client.createDeviceToken(email: email, password: password, deviceName: DeviceName.current)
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
        let client = client

        do {
            let result = try await client.signUp(
                username: username,
                email: email,
                password: password,
                timezone: TimeZone.current.identifier,
                deviceName: DeviceName.current
            )

            // As in `performSignIn`: an account created on the server we just
            // left is not this session's account.
            guard client === self.client else { return }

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
        guard let token = EmailVerificationLink.token(from: input) else {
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

    /// The one path that turns a minted device token into a signed-in session,
    /// whatever produced it. Internal rather than private only because the
    /// Apple half lives in `SessionStore+Apple.swift`; nothing outside the
    /// session layer should call it.
    func performSignIn(
        checkSignupAvailabilityOnFailure: Bool = false,
        _ request: @escaping () async throws -> ActionResult<NewApiKey>
    ) async {
        guard !isSigningIn else { return }

        isSigningIn = true
        signInError = nil
        verificationNotice = nil
        defer { isSigningIn = false }

        let client = client

        do {
            let result = try await request()

            // Servers changed while this was in flight, so the key came from
            // the one being left: storing it would leave the app "signed in"
            // with a credential the current server never issued. It stays on
            // the old account, as it would if the app were killed here.
            guard client === self.client else { return }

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
}

extension SessionStore {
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
        discardCredentialsLocally()
        state = .signedOut
    }

    /// Everything sign-out clears that doesn't need to await anything.
    ///
    /// Split out so `changeServer(to:)` can clear and re-point in one
    /// uninterrupted step; it publishes `.signedOut` itself, afterwards.
    private func discardCredentialsLocally() {
        try? tokenStore.clear()
        signInError = nil
        signupError = nil
        verificationError = nil
        verificationNotice = nil
        lastCompletedVerificationToken = nil
    }

    func continueWithoutVerification() {
        verificationError = nil
        verificationNotice = nil
        state = .signedIn
    }

    func clearVerificationFeedback() {
        verificationError = nil
        verificationNotice = nil
    }
}
