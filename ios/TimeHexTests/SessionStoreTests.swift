//
//  SessionStoreTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #72 acceptance: cold launch routes by stored credentials, and sign-out
/// revokes the token server-side.
@Suite("Session store")
@MainActor
struct SessionStoreTests {
    @Test("a cold launch with no stored token lands on sign-in")
    func restoreSignedOut() {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore())

        #expect(session.state == .restoring)
        session.restore()
        #expect(session.state == .signedOut)
    }

    @Test("a cold launch with a stored token lands signed in")
    func restoreSignedIn() {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "abc", apiKeyId: 4))
        let session = SessionStore(tokenStore: store)

        session.restore()

        #expect(session.state == .signedIn)
    }

    @Test("a successful sign-in persists both the key and its id")
    func signInPersistsToken() async {
        let store = InMemoryDeviceTokenStore()
        let session = SessionStore(tokenStore: store)

        await session.signIn(email: "sean@example.com", password: "hunter2")

        // The id is what sign-out needs in order to revoke; losing it would
        // strand the key on the account.
        #expect(store.load() == DeviceToken(key: "6f1c2e...-uuid", apiKeyId: 4, server: "https://stub.timehex.test"))
        #expect(session.state == .signedIn)
        #expect(session.signInError == nil)
    }

    @Test("bad credentials surface the message and store nothing")
    func signInFailure() async {
        let store = InMemoryDeviceTokenStore()
        let session = SessionStore(tokenStore: store, responder: { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenBadCredentials))
        })
        // The sign-in screen is only reachable after restore, so start there.
        session.restore()

        await session.signIn(email: "sean@example.com", password: "wrong")

        #expect(session.state == .signedOut)
        #expect(session.signInError == "Invalid credentials")
        #expect(store.load() == nil)
    }

    @Test("rate limiting gets its own copy, not the raw developer message")
    func signInRateLimited() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenRateLimited))
        })

        await session.signIn(email: "sean@example.com", password: "hunter2")

        #expect(session.signInError == "Too many attempts. Wait a minute and try again.")
    }

    @Test("empty fields are rejected without a network call")
    func signInValidatesInput() async {
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenSuccess))
        })

        await session.signIn(email: "   ", password: "")

        #expect(session.signInError == "Enter your email and password.")
        #expect(recorder.requests.isEmpty)
    }

    @Test("Sign in with Apple posts the nonce and stores the returned token")
    func appleSignInPersistsToken() async throws {
        let store = InMemoryDeviceTokenStore()
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenSuccess))
        })

        await session.signUpWithApple(AppleCredential(
            identityToken: "apple-identity-token",
            authorizationCode: "apple-code",
            rawNonce: "raw-nonce",
            fullName: "Sean Lindell"
        ))

        let request = try #require(recorder.requests.first { $0.stubPath != "/api/version" })
        #expect(request.url?.path == "/api/auth/apple")
        #expect(request.jsonBody?["identityToken"] as? String == "apple-identity-token")
        #expect(request.jsonBody?["authorizationCode"] as? String == "apple-code")
        #expect(request.jsonBody?["nonce"] as? String == "raw-nonce")
        #expect(request.jsonBody?["fullName"] as? String == "Sean Lindell")
        #expect(request.jsonBody?["timezone"] as? String == TimeZone.current.identifier)
        #expect(request.jsonBody?["deviceName"] is String)
        #expect(store.load() == DeviceToken(key: "6f1c2e...-uuid", apiKeyId: 4, server: "https://stub.timehex.test"))
        #expect(session.state == .signedIn)
    }

    @Test("Apple signup refreshes a disabled signup gate")
    func appleSignupDisabled() async {
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            _ = recorder.record(request)
            let fixture = request.httpMethod == "GET"
                ? Fixtures.signupAvailabilityDisabled
                : Fixtures.signupDisabled
            return (.stub(status: 200), Fixtures.data(fixture))
        })

        await session.signUpWithApple(AppleCredential(identityToken: "apple-identity-token", rawNonce: "raw-nonce"))

        #expect(recorder.requests.map(\.stubPath) == ["/api/version", "/api/auth/apple", "/api/auth/signup"])
        #expect(session.signupAvailability == .disabled)
        #expect(session.signInError == "TimeHex isn't accepting new accounts right now.")
    }

    @Test("signup availability mirrors the server flag")
    func signupAvailability() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            #expect(request.url?.path == "/api/auth/signup")
            #expect(request.httpMethod == "GET")
            return (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
        })

        await session.loadSignupAvailability()

        #expect(session.signupAvailability == .enabled)
    }

    @Test("signup validates locally without spending a rate-limited request")
    func signupValidatesInput() async {
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.signupSuccess))
        })

        await session.signUp(
            username: "Sean",
            email: "not-an-email",
            password: "short",
            passwordConfirmation: "different"
        )

        #expect(session.signupError == "Enter a valid email address.")
        #expect(recorder.requests.isEmpty)
    }

    @Test("successful signup stores the token and waits for verification")
    func signupPersistsToken() async throws {
        let store = InMemoryDeviceTokenStore()
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.signupSuccess))
        })

        await session.signUp(
            username: "  Sean  ",
            email: "  SEAN@example.com ",
            password: "hunter22",
            passwordConfirmation: "hunter22"
        )

        let request = try #require(recorder.requests.first { $0.stubPath != "/api/version" })
        #expect(request.url?.path == "/api/auth/signup")
        #expect(request.httpMethod == "POST")
        #expect(request.jsonBody?["username"] as? String == "Sean")
        #expect(request.jsonBody?["email"] as? String == "SEAN@example.com")
        #expect(request.jsonBody?["password"] as? String == "hunter22")
        #expect(request.jsonBody?["retypePassword"] as? String == "hunter22")
        #expect(request.jsonBody?["deviceName"] is String)
        #expect(request.jsonBody?["timezone"] as? String == TimeZone.current.identifier)
        #expect(store.load() == DeviceToken(key: "signup-device-key", apiKeyId: 8, server: "https://stub.timehex.test"))
        #expect(session.state == .awaitingEmailVerification(email: "SEAN@example.com"))
    }

    @Test("signup sends the address as typed so the server folds A–Z only")
    func signupPreservesCaseForServerFolding() async throws {
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.signupSuccess))
        })

        await session.signUp(
            username: "Élodie",
            email: "  Élodie@Example.com ",
            password: "hunter22",
            passwordConfirmation: "hunter22"
        )

        let request = try #require(recorder.requests.first { $0.stubPath != "/api/version" })
        #expect(request.jsonBody?["email"] as? String == "Élodie@Example.com")
        #expect(session.state == .awaitingEmailVerification(email: "Élodie@Example.com"))
    }

    @Test("signup ignores a second submission while the first is in flight")
    func signupIgnoresConcurrentSubmission() async {
        let recorder = RequestRecorder()
        let requestStarted = DispatchSemaphore(value: 0)
        let responseGate = DispatchSemaphore(value: 0)
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            // After a signup, the app asks whether the server can send email.
            if request.stubPath == "/api/auth/providers" {
                return (.stub(status: 200), Fixtures.data(#"{"Email":true}"#))
            }
            if request.stubPath == "/api/version" {
                return (.stub(status: 200), Fixtures.data(#"{"ApiVersion":1,"MinimumClientApiVersion":1}"#))
            }
            _ = recorder.record(request)
            requestStarted.signal()
            guard responseGate.wait(timeout: .now() + 30) == .success else {
                throw URLError(.timedOut)
            }
            return (.stub(status: 200), Fixtures.data(Fixtures.signupSuccess))
        })

        let firstSignup = Task {
            await session.signUp(
                username: "Sean",
                email: "sean@example.com",
                password: "hunter22",
                passwordConfirmation: "hunter22"
            )
        }
        let didStart = await withCheckedContinuation { continuation in
            DispatchQueue.global().async {
                continuation.resume(returning: requestStarted.wait(timeout: .now() + 30) == .success)
            }
        }
        #expect(didStart)
        guard didStart else {
            responseGate.signal()
            await firstSignup.value
            return
        }

        await session.signUp(
            username: "Sean",
            email: "sean@example.com",
            password: "hunter22",
            passwordConfirmation: "hunter22"
        )
        responseGate.signal()
        await firstSignup.value

        #expect(recorder.requests.count == 1)
        #expect(session.state == .awaitingEmailVerification(email: "sean@example.com"))
    }

    @Test("disabled signup is reflected in state and stores no token")
    func disabledSignup() async {
        let store = InMemoryDeviceTokenStore()
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorder.record(request)
            let fixture = request.httpMethod == "GET"
                ? Fixtures.signupAvailabilityDisabled
                : Fixtures.signupDisabled
            return (.stub(status: 200), Fixtures.data(fixture))
        })
        session.restore()

        await session.signUp(
            username: "Sean",
            email: "sean@example.com",
            password: "hunter22",
            passwordConfirmation: "hunter22"
        )

        #expect(session.signupAvailability == .disabled)
        #expect(session.signupError == "TimeHex isn't accepting new accounts right now.")
        #expect(recorder.requests.map(\.stubPath) == ["/api/version", "/api/auth/signup", "/api/auth/signup"])
        #expect(store.load() == nil)
        #expect(session.state == .signedOut)
    }
}

@Suite("Session store sign-out")
@MainActor
struct SessionStoreSignOutTests {
    @Test("sign-out revokes the token server-side and clears the Keychain")
    func signOutRevokes() async {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "abc", apiKeyId: 4))
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
        })
        session.restore()

        await session.signOut()

        #expect(recorder.requests.count == 1)
        #expect(recorder.requests[0].url?.path == "/api/user/deleteApiKey")
        #expect(store.load() == nil)
        #expect(session.state == .signedOut)
    }

    @Test("sign-out still clears locally when the revoke call fails")
    func signOutWhenOffline() async {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "abc", apiKeyId: 4))
        let session = SessionStore(tokenStore: store, responder: { _, _ in
            throw URLError(.notConnectedToInternet)
        })
        session.restore()

        await session.signOut()

        // Otherwise an offline user would be stuck signed in on the device.
        #expect(store.load() == nil)
        #expect(session.state == .signedOut)
    }

    @Test("a 401 on any request drops the dead token and signs out")
    func unauthorizedForcesSignOut() async {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "revoked", apiKeyId: 4))
        let session = SessionStore(tokenStore: store, responder: { _, _ in
            (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError))
        })
        session.restore()
        #expect(session.state == .signedIn)

        _ = try? await session.client.buckets()

        #expect(session.state == .signedOut)
        #expect(store.load() == nil)
    }
}

// MARK: - Test seam

@MainActor
extension SessionStore {
    /// Signup and verification tests hold one response while sending another
    /// action. Keep those waits off CFNetwork's shared protocol queue so
    /// unrelated requests can proceed when the suites run in parallel.
    ///
    /// The stub registration outlives the initializer, which is fine for a test
    /// process: each `SessionStore` gets its own token, so parallel suites can't
    /// cross-talk.
    convenience init(
        tokenStore: any DeviceTokenStoring,
        serverSelection: ServerSelection = ServerSelection(),
        responder: @escaping @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data) = { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenSuccess))
        }
    ) {
        let recorder = RequestRecorder()
        let token = ConcurrentStubURLProtocol.register { request in
            let attempt = recorder.record(request)
            return try responder(request, attempt)
        }

        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ConcurrentStubURLProtocol.self]
        configuration.httpAdditionalHeaders = [ConcurrentStubURLProtocol.tokenHeader: token]

        self.init(
            tokenStore: tokenStore,
            environment: .custom(URL(string: "https://stub.timehex.test")!),
            session: URLSession(configuration: configuration),
            serverSelection: serverSelection
        )
    }
}
