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
    /// Whether the server can send email, as last asked at signup. Decides
    /// whether the verification screen may say a link was sent.
    private(set) var emailDelivery: EmailDeliveryState = .unknown

    /// Rebuilt, never mutated, by `changeServer(to:)`.
    private(set) var client: APIClient

    /// Which server `client` talks to. On screen in both places you can sign
    /// in, so nobody has to guess whose data they are looking at.
    private(set) var environment: APIEnvironment

    var versionReads = ServerVersionReads() // of `client`'s server; internal for `+Version`
    let tokenStore: any DeviceTokenStoring // internal for `+AccountDeletion`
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
        client = relay.client(for: environment, session: session, tokenStore: tokenStore)

        // A 401 means the stored token is dead — there is nothing to revoke, so
        // drop it locally rather than calling the server.
        relay.setHandler { [weak self] rejected in
            await self?.credentialRejected(rejected)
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
        let target: APIEnvironment = environment.baseURL == APIEnvironment.builtIn.baseURL ? .builtIn : environment
        guard target != self.environment else { return }

        // Revoke on the way out, while `client` still points at the server that
        // minted the token — afterwards there is nothing that could.
        if let token = tokenStore.token(for: self.environment) {
            _ = try? await client.deleteApiKey(id: token.apiKeyId)
        }

        // No `await` from here to `state = .signedOut`: a sign-in started in a
        // suspension part-way through would post the password to the old server.
        discardCredentialsLocally()
        if case let .custom(url) = target {
            serverSelection.select(url)
        } else {
            serverSelection.clear()
        }
        self.environment = target
        versionReads = ServerVersionReads() // `RootView` asks the new server
        relay.setHandler { _ in } // the outgoing client's 401s no longer mean anything
        let relay = UnauthorizedRelay()
        self.relay = relay
        relay.setHandler { [weak self] rejected in await self?.credentialRejected(rejected) }
        client = relay.client(for: target, session: session, tokenStore: tokenStore)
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

    func signUp(username: String, email: String, password: String, passwordConfirmation: String) async {
        guard !isSigningUp else { return }
        let username = username.trimmingCharacters(in: .whitespacesAndNewlines)
        // Server folds A–Z only; lowercasing here would break non-ASCII emails.
        let email = email.trimmingCharacters(in: .whitespacesAndNewlines)

        if let validationError = SignupValidation.error(
            username: username, email: email, password: password, passwordConfirmation: passwordConfirmation
        ) {
            signupError = validationError
            return
        }

        isSigningUp = true
        (signupError, signInError) = (nil, nil) // the signup screen shows either
        defer { isSigningUp = false }
        let client = client
        guard await fitsServer(), client === self.client else { return }

        do {
            let result = try await client.signUp(
                username: username, email: email, password: password,
                timezone: TimeZone.current.identifier, deviceName: DeviceName.current
            )

            // As in `performSignIn`: an account on a server just left isn't this session's.
            guard client === self.client else { return }

            guard result.success, let newKey = result.responseObject else {
                signupError = result.isRateLimited
                    ? "Too many accounts have been created from this network. Please try again later."
                    : await gatedRejectionMessage(result, client: client) ?? signupError
                return
            }

            try tokenStore.save(DeviceToken(key: newKey.key, apiKeyId: newKey.id, server: client.environment.credentialScope))
            verificationError = nil
            // Signup succeeds whether or not an email went out; only the capability list says if one could.
            let providers = try? await client.authProviders()
            guard client === self.client else { return }
            emailDelivery = providers.map { $0.email ? .available : .unavailable } ?? .unknown
            verificationNotice = emailDelivery == .available
                ? "We sent a verification link to \(email)."
                : nil
            state = .awaitingEmailVerification(email: email)
        } catch {
            // Not ours to show if from a server since left; cancelling isn't failing.
            guard client === self.client, !(error is CancellationError) else { return }
            signupError = (error as? APIError)?.userMessage ?? "Couldn't create your account. Please try again."
        }
    }

    func resetSignup() {
        (signupError, signInError) = (nil, nil)
        clearVerificationFeedback()
    }

    // MARK: - Email verification

    func resendVerificationEmail() async {
        isResendingVerification = true
        verificationError = nil
        verificationNotice = nil
        defer { isResendingVerification = false }
        let client = client

        do {
            let result = try await client.startEmailVerification()
            guard client === self.client else { return }
            if result.success {
                verificationNotice = "A new verification email is on its way."
            } else {
                verificationError = result.isRateLimited
                    ? "Too many requests. Please wait before sending another email."
                    : (result.responseObject ?? "Couldn't send another email. Please try again.")
            }
        } catch {
            // After a 401 the session is already signed out; an error set now
            // would resurface as the next session's first alert.
            guard client === self.client, state != .signedOut, !(error is CancellationError) else { return }
            verificationError = (error as? APIError)?.userMessage ?? "Couldn't send another email. Please try again."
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
        let client = client

        do {
            let result = try await client.completeEmailVerification(token: token)
            guard client === self.client else { return } // answered by a server since left
            guard result.success else {
                verificationError = result.message
                return
            }

            verificationNotice = "Your email has been verified."
            emailVerificationRevision &+= 1
            lastCompletedVerificationToken = token
            state = tokenStore.token(for: environment) == nil ? .signedOut : .signedIn
        } catch {
            guard client === self.client, !(error is CancellationError) else { return }
            verificationError = (error as? APIError)?.userMessage ?? "Couldn't verify your email. Please try again."
        }
    }

    /// The one path from a minted device token to a session (internal for `+Apple`).
    func performSignIn(
        checkSignupAvailabilityOnFailure: Bool = false,
        _ request: @escaping () async throws -> ActionResult<NewApiKey>
    ) async {
        guard !isSigningIn else { return }

        isSigningIn = true
        signInError = nil
        signupError = nil // the signup screen shows it first, hiding this attempt's
        // Earlier verification feedback would open the session as an alert.
        verificationNotice = nil
        verificationError = nil
        defer { isSigningIn = false }

        let client = client
        guard await fitsServer(), client === self.client else { return }

        do {
            let result = try await request()

            // Servers changed in flight: the key stays on the old account, as if the app died.
            guard client === self.client else { return }

            guard result.success, let newKey = result.responseObject else {
                // Throttling is a domain failure, not HTTP 429; the raw message is developer-facing.
                if result.isRateLimited {
                    signInError = "Too many attempts. Wait a minute and try again."
                } else if checkSignupAvailabilityOnFailure {
                    signInError = await gatedRejectionMessage(result, client: client) ?? signInError
                } else {
                    signInError = result.message
                }
                return
            }

            try tokenStore.save(DeviceToken(key: newKey.key, apiKeyId: newKey.id, server: client.environment.credentialScope))
            signInError = nil
            state = .signedIn
        } catch {
            // As in `signUp`.
            guard client === self.client, !(error is CancellationError) else { return }
            signInError = (error as? APIError)?.userMessage ?? "Couldn't sign in. Please try again."
        }
    }

    /// Why signup was refused, per the capability endpoint, not the dev-facing `Message`;
    /// nil when the server changed meanwhile.
    private func gatedRejectionMessage(_ result: ActionResult<NewApiKey>, client: APIClient) async -> String? {
        let availability = try? await client.signupAvailability()
        guard client === self.client else { return nil }
        if let availability {
            signupAvailability = availability.enabled ? .enabled : .disabled
        }
        return availability?.enabled == false ? "TimeHex isn't accepting new accounts right now." : result.message
    }
}

extension SessionStore {
    // MARK: - Lifecycle

    /// Resolves launch-time auth state from the Keychain, without a round-trip:
    /// the first real request surfaces a revoked token as a 401 anyway.
    func restore() {
        // A pre-scoping token is this server's; re-saving files it and keeps it out of backups.
        if let legacy = tokenStore.load(), legacy.server == nil {
            try? tokenStore.save(DeviceToken(key: legacy.key, apiKeyId: legacy.apiKeyId, server: environment.credentialScope))
        }
        state = tokenStore.token(for: environment) == nil ? .signedOut : .signedIn
    }

    func loadSignupAvailability() async {
        signupAvailability = .checking
        let client = client
        do {
            let availability = try await client.signupAvailability()
            // From a server since left: the new one's own check would be overwritten.
            guard client === self.client else { return }
            signupAvailability = availability.enabled ? .enabled : .disabled
        } catch {
            guard client === self.client else { return }
            // A failed check is no claim that signup is disabled (the POST still
            // enforces the flag), and a cancelled one is no answer: ask again.
            signupAvailability = error is CancellationError ? .checking : .unavailable
        }
    }

    // MARK: - Sign out

    /// Revokes the token server-side, then clears it locally — even if the revoke fails, or an
    /// offline user would be stuck signed in — unless another sign-in took over during the revoke.
    func signOut() async {
        let (client, token) = (client, tokenStore.token(for: environment))
        if let token {
            _ = try? await client.deleteApiKey(id: token.apiKeyId)
        }
        guard client === self.client, tokenStore.load()?.key == token?.key else { return }
        await discardCredentials()
    }

    func discardCredentials(notice: String? = nil) async { // internal for `+AccountDeletion`
        discardCredentialsLocally()
        state = .signedOut
        verificationNotice = notice // the sign-in screen shows it
    }

    /// Only the refused token is dead; a slow request can outlive a re-sign-in.
    private func credentialRejected(_ rejectedToken: String) async {
        guard tokenStore.load()?.key == rejectedToken else { return }
        await discardCredentials()
    }

    func reportVerificationLinkFromAnotherServer(_ link: URL) {
        verificationNotice = nil
        verificationError = EmailVerificationLink.foreignLinkMessage(link, current: environment)
    }

    /// Sign in with Apple ended without a credential. Only cancelling is silent.
    func reportAppleSignInFailure(_ error: (any Error)?, isSignup: Bool) {
        guard let message = AppleSignIn.failureMessage(for: error) else { return }
        if isSignup {
            signupError = message
        } else {
            signInError = message
        }
    }

    /// Everything sign-out clears that doesn't need to await anything, split out
    /// so `changeServer(to:)` can clear and re-point in one uninterrupted step.
    private func discardCredentialsLocally() {
        try? tokenStore.clear()
        emailDelivery = .unknown
        (signInError, signupError) = (nil, nil)
        clearVerificationFeedback()
        lastCompletedVerificationToken = nil
    }

    func continueWithoutVerification() {
        clearVerificationFeedback()
        state = .signedIn
    }

    func clearVerificationFeedback() {
        verificationError = nil
        verificationNotice = nil
    }
}
