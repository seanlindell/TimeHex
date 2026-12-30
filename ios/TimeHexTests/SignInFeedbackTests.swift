//
//  SignInFeedbackTests.swift
//  TimeHexTests
//

import AuthenticationServices
import Foundation
import Testing
@testable import TimeHex

// MARK: - Sign-in and verification feedback

@Suite("Credentials: sign-in feedback")
@MainActor
struct SignInFeedbackTests {
    /// IOS-16
    @Test("signup on a server with no email provider claims no email was sent")
    func signupWithoutEmailDelivery() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            switch (request.httpMethod, request.stubPath) {
            case ("POST", "/api/auth/signup"):
                (.stub(status: 200), Fixtures.data(Fixtures.signupSuccess))
            case ("GET", "/api/auth/providers"):
                (.stub(status: 200), Fixtures.data(#"{"Google":false,"Apple":false,"Email":false,"Turnstile":false}"#))
            default:
                (.stub(status: 404), Data())
            }
        })
        session.restore()

        await session.signUp(
            username: "Example",
            email: "test@example.test",
            password: "fixture-password",
            passwordConfirmation: "fixture-password"
        )

        #expect(session.state == .awaitingEmailVerification(email: "test@example.test"))
        #expect(session.verificationNotice == nil)
        #expect(session.emailDelivery == .unavailable)
    }

    @Test("signup on a server that sends email says the link was sent")
    func signupWithEmailDelivery() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            switch (request.httpMethod, request.stubPath) {
            case ("POST", "/api/auth/signup"):
                (.stub(status: 200), Fixtures.data(Fixtures.signupSuccess))
            default:
                (.stub(status: 200), Fixtures.data(#"{"Google":false,"Apple":false,"Email":true,"Turnstile":false}"#))
            }
        })
        session.restore()

        await session.signUp(
            username: "Example",
            email: "test@example.test",
            password: "fixture-password",
            passwordConfirmation: "fixture-password"
        )

        #expect(session.emailDelivery == .available)
        #expect(session.verificationNotice == "We sent a verification link to test@example.test.")
    }

    /// IOS2-7
    @Test("a resend refused by a revoked token doesn't leak an alert into the next session")
    func revokedResendDoesNotLeak() async {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "revoked-key", apiKeyId: 8))
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            switch request.stubPath {
            case "/api/email/startVerification":
                (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError))
            case "/api/auth/token":
                (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenSuccess))
            default:
                (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
            }
        })
        session.restore()

        await session.resendVerificationEmail()
        #expect(session.state == .signedOut)
        #expect(session.verificationError == nil)

        await session.signIn(email: "person@example.test", password: "hunter2")
        #expect(session.state == .signedIn)
        #expect(session.verificationError == nil)
    }

    @Test("signing in clears verification feedback left from before")
    func signInClearsVerificationError() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            request.stubPath == "/api/email/completeVerification"
                ? (.stub(status: 200), Fixtures.data(#"{"Success":false,"Message":"Token expired","ResponseObject":null}"#))
                : (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenSuccess))
        })
        session.restore()

        await session.completeEmailVerification(from: "expired-token")
        #expect(session.verificationError == "Token expired")

        await session.signIn(email: "person@example.test", password: "hunter2")
        #expect(session.verificationError == nil)
    }

    /// IOS2-19
    @Test("only a cancelled Apple ceremony is silent")
    func appleFailureMessages() {
        #expect(AppleSignIn.failureMessage(for: ASAuthorizationError(.canceled)) == nil)
        #expect(AppleSignIn.failureMessage(for: ASAuthorizationError(.failed)) != nil)
        #expect(AppleSignIn.failureMessage(for: nil) != nil)

        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore())
        session.reportAppleSignInFailure(ASAuthorizationError(.canceled), isSignup: false)
        #expect(session.signInError == nil)
        session.reportAppleSignInFailure(ASAuthorizationError(.unknown), isSignup: false)
        #expect(session.signInError != nil)
        session.reportAppleSignInFailure(ASAuthorizationError(.invalidResponse), isSignup: true)
        #expect(session.signupError != nil)
    }

    /// IOS2-13
    @Test("an APIError reads as its user message wherever only Error is known")
    func apiErrorDescription() {
        let error: any Error = APIError.unauthorized
        #expect(error.localizedDescription == APIError.unauthorized.userMessage)
    }

    @Test("the intents speak an APIError as its user message")
    func intentsSpeakUserMessage() async {
        do {
            _ = try await FlowIntentSupport.speakable { () async throws -> Int in
                throw APIError.transport(code: .notConnectedToInternet)
            }
            Issue.record("expected a throw")
        } catch let failure as IntentFailure {
            #expect(failure.message == APIError.transport(code: .notConnectedToInternet).userMessage)
        } catch {
            Issue.record("expected IntentFailure, got \(error)")
        }
    }
}

// MARK: - Review pass 1

@Suite("Credentials: review follow-ups")
@MainActor
struct CredentialFollowUpTests {
    @Test("a refused signup's gate check answered after a server change writes nothing")
    func lateGateCheckAfterServerChange() async throws {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let checkStarted = DispatchSemaphore(value: 0)
        let checkGate = DispatchSemaphore(value: 0)
        let stubToken = ConcurrentStubURLProtocol.register { request in
            switch (request.url?.host, request.httpMethod, request.url?.path) {
            case ("stub.timehex.test", "POST", "/api/auth/signup"):
                return (.stub(status: 200), Fixtures.data(Fixtures.signupDisabled))
            case ("stub.timehex.test", "GET", "/api/auth/signup"):
                checkStarted.signal()
                _ = checkGate.wait(timeout: .now() + 10)
                return (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityDisabled))
            default:
                return (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            }
        }
        defer { ConcurrentStubURLProtocol.unregister(stubToken) }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ConcurrentStubURLProtocol.self]
        configuration.httpAdditionalHeaders = [ConcurrentStubURLProtocol.tokenHeader: stubToken]
        let session = try SessionStore(
            tokenStore: InMemoryDeviceTokenStore(),
            environment: .custom(#require(URL(string: "https://stub.timehex.test"))),
            session: URLSession(configuration: configuration),
            serverSelection: ServerSelection(defaults: defaults.suite)
        )
        session.restore()

        let signup = Task {
            await session.signUp(
                username: "Example", email: "a@example.test",
                password: "fixture-password", passwordConfirmation: "fixture-password"
            )
        }
        #expect(await wait(for: checkStarted))
        try await session.changeServer(to: .custom(#require(URL(string: "https://second.timehex.test"))))
        checkGate.signal()
        await signup.value

        #expect(session.signupError == nil)
        #expect(session.signupAvailability == .enabled)
    }

    @Test("an Apple signup clears the signup error left by an earlier attempt")
    func appleSignupClearsStaleSignupError() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            request.stubPath == "/api/auth/signup"
                ? (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
                : (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenBadCredentials))
        })
        session.reportAppleSignInFailure(ASAuthorizationError(.failed), isSignup: true)
        #expect(session.signupError != nil)

        await session.signUpWithApple(AppleCredential(identityToken: "token", rawNonce: "nonce"))

        #expect(session.signupError == nil)
        #expect(session.signInError == "Invalid credentials")
    }

    @Test("a sign-out whose revoke outlives a new sign-in leaves the new sign-in alone")
    func lateSignOutKeepsNewSession() async {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "old", apiKeyId: 1))
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            if request.stubPath == "/api/user/deleteApiKey" {
                // Signed out by a 401 and back in while the revoke hung.
                try? store.save(DeviceToken(key: "new", apiKeyId: 2))
            }
            return (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
        })
        session.restore()

        await session.signOut()

        #expect(store.load()?.key == "new")
        #expect(session.state == .signedIn)
    }

    @Test("an ordinary sign-out still clears the token")
    func signOutClears() async {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "key", apiKeyId: 1))
        let session = SessionStore(tokenStore: store, responder: { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
        })
        session.restore()

        await session.signOut()

        #expect(store.load() == nil)
        #expect(session.state == .signedOut)
    }

    @Test("an email signup clears a sign-in error left by an Apple attempt")
    func emailSignupClearsSignInError() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            request.stubPath == "/api/auth/signup"
                ? (.stub(status: 200), Fixtures.data(Fixtures.signupSuccess))
                : (.stub(status: 200), Fixtures.data(#"{"Email":true}"#))
        })
        session.reportAppleSignInFailure(ASAuthorizationError(.failed), isSignup: false)
        #expect(session.signInError != nil)

        await session.signUp(
            username: "Example", email: "a@example.test",
            password: "fixture-password", passwordConfirmation: "fixture-password"
        )

        #expect(session.signInError == nil)
    }

    @Test("the Refresh intent's 401 clears the store it was given")
    func refreshIntentUsesItsStore() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = TrackingSnapshotStore(defaults: defaults.suite, currentOwner: { "server#1" })
        store.save(.preview)
        let api = StubbedAPI(deviceToken: "revoked") { _, _ in
            (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError))
        }
        defer { api.finish() }

        await #expect(throws: IntentFailure.self) {
            _ = try await FlowIntentSupport.refresh(client: api.client, store: store)
        }
        #expect(store.load() == nil)
    }

    @Test("an intent's 401 takes the cached snapshot down")
    func intentUnauthorizedClears() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = TrackingSnapshotStore(defaults: defaults.suite, currentOwner: { "server#1" })
        store.save(.preview)

        await #expect(throws: IntentFailure.self) {
            try await FlowIntentSupport.speakable(store: store) { () async throws -> Int in
                throw APIError.unauthorized
            }
        }
        #expect(store.load() == nil)
    }

    @Test("the widget's own 401 handling clears without asking for a reload, and only for its sign-in")
    func widgetRejection() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let owner = SnapshotOwnershipTests.Owner("server#1")
        let store = TrackingSnapshotStore(defaults: defaults.suite, currentOwner: { owner.current })
        let claim = store.claim()
        store.save(.preview)

        owner.current = "server#2"
        #expect(await TrackingSync.credentialRejected(store: store, claim: claim, fromWidgetTimeline: true) == false)

        owner.current = "server#1"
        #expect(await TrackingSync.credentialRejected(store: store, claim: claim, fromWidgetTimeline: true))
        #expect(store.load() == nil)
    }
}

// MARK: - Helpers

/// Waits on a semaphore without blocking the cooperative pool.
func wait(for semaphore: DispatchSemaphore) async -> Bool {
    await withCheckedContinuation { continuation in
        DispatchQueue.global().async {
            continuation.resume(returning: semaphore.wait(timeout: .now() + 10) == .success)
        }
    }
}

/// `StubURLProtocol` with its handler run off CFNetwork's protocol queue, so a
/// handler that blocks (to hold a request in flight) doesn't stall the others.
final class ConcurrentStubURLProtocol: URLProtocol {
    typealias Handler = @Sendable (URLRequest) throws -> (HTTPURLResponse, Data)

    static let tokenHeader = "X-Concurrent-Stub-Token"

    private static let lock = NSLock()
    private nonisolated(unsafe) static var handlers: [String: Handler] = [:]

    static func register(_ handler: @escaping Handler) -> String {
        let token = UUID().uuidString
        lock.withLock { handlers[token] = handler }
        return token
    }

    static func unregister(_ token: String) {
        _ = lock.withLock { handlers.removeValue(forKey: token) }
    }

    private static func handler(for request: URLRequest) -> Handler? {
        guard let token = request.value(forHTTPHeaderField: tokenHeader) else { return nil }
        return lock.withLock { handlers[token] }
    }

    override static func canInit(with request: URLRequest) -> Bool {
        handler(for: request) != nil
    }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest {
        request
    }

    override func startLoading() {
        guard let handler = Self.handler(for: request) else {
            client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
            return
        }
        let request = request
        DispatchQueue.global().async {
            do {
                let (response, data) = try handler(request)
                self.client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
                self.client?.urlProtocol(self, didLoad: data)
                self.client?.urlProtocolDidFinishLoading(self)
            } catch {
                self.client?.urlProtocol(self, didFailWithError: error)
            }
        }
    }

    override func stopLoading() {}
}
