//
//  CredentialIsolationTests.swift
//  TimeHexTests
//

import Foundation
import Security
import Testing
@testable import TimeHex

/// #295: a device token goes only to the server that minted it, only to the
/// routes that need it, and a dead or replaced one leaves nothing behind.
@Suite("Credentials: scoping and isolation")
@MainActor
struct CredentialIsolationTests {
    private static let otherServer = URL(string: "https://second.timehex.test")!

    // MARK: - IOS-3: a client never carries another server's token

    @Test("a client kept across a server change doesn't send the new server's token to the old one")
    func outgoingClientSendsNoForeignToken() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let recorded = RequestRecorder()
        let session = SessionStore(
            tokenStore: InMemoryDeviceTokenStore(),
            serverSelection: ServerSelection(defaults: defaults.suite),
            responder: { request, _ in
                _ = recorded.record(request)
                let json = request.stubPath == "/api/auth/token"
                    ? Fixtures.deviceTokenSuccess
                    : Fixtures.signupAvailabilityEnabled
                return (.stub(status: 200), Fixtures.data(json))
            }
        )
        let outgoingClient = session.client

        await session.changeServer(to: .custom(Self.otherServer))
        await session.signIn(email: "test@example.test", password: "fixture")
        #expect(session.state == .signedIn)

        // An authenticated read from the client the switch replaced.
        _ = try? await outgoingClient.buckets()

        let oldServerRequests = recorded.requests.filter { $0.url?.host == "stub.timehex.test" }
        #expect(oldServerRequests.contains { $0.stubPath == "/api/bucket/all" })
        #expect(oldServerRequests.allSatisfy { $0.value(forHTTPHeaderField: "Authorization") == nil })
    }

    @Test("a token is scoped to the server that minted it")
    func tokenScope() throws {
        let stub = try APIEnvironment.custom(#require(URL(string: "https://stub.timehex.test")))
        let other = APIEnvironment.custom(Self.otherServer)
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "k", apiKeyId: 1, server: stub.credentialScope))

        #expect(store.token(for: stub)?.key == "k")
        #expect(store.token(for: other) == nil)
        // Saved before scoping existed: taken as the current server's.
        let legacy = InMemoryDeviceTokenStore(token: DeviceToken(key: "k", apiKeyId: 1))
        #expect(legacy.token(for: other)?.key == "k")
    }

    @Test("restore files a pre-scoping token under the current server")
    func restoreStampsLegacyToken() {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "legacy", apiKeyId: 3))
        let session = SessionStore(tokenStore: store)
        session.restore()

        #expect(session.state == .signedIn)
        #expect(store.load()?.server == "https://stub.timehex.test")
        #expect(store.load()?.key == "legacy")
    }

    @Test("sign-in records which server minted the token")
    func signInStampsServer() async {
        let store = InMemoryDeviceTokenStore()
        let session = SessionStore(tokenStore: store)
        await session.signIn(email: "a@example.test", password: "secret")

        #expect(store.load()?.server == session.environment.credentialScope)
    }

    @Test("a late 401 for a token since replaced doesn't sign the new session out")
    func lateUnauthorizedForReplacedToken() async {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "old-key", apiKeyId: 1))
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            if request.value(forHTTPHeaderField: "Authorization") == "old-key" {
                // Signed out and back in while this request was in flight.
                try? store.save(DeviceToken(key: "new-key", apiKeyId: 2))
                return (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError))
            }
            return (.stub(status: 200), Fixtures.data(Fixtures.buckets))
        })
        session.restore()
        #expect(session.state == .signedIn)

        _ = try? await session.client.buckets()

        #expect(session.state == .signedIn)
        #expect(store.load()?.key == "new-key")
    }

    @Test("a 401 for the stored token still signs out")
    func unauthorizedForCurrentTokenSignsOut() async {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "dead", apiKeyId: 1))
        let session = SessionStore(tokenStore: store, responder: { _, _ in
            (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError))
        })
        session.restore()

        _ = try? await session.client.buckets()

        #expect(session.state == .signedOut)
        #expect(store.load() == nil)
    }

    // MARK: - IOS2-8: the server being left can't write to the new one's screen

    @Test("a late failed sign-in from the old server leaves the new server's screen alone")
    func lateSignInFailure() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let session = SessionStore(
            tokenStore: InMemoryDeviceTokenStore(),
            serverSelection: ServerSelection(defaults: defaults.suite),
            responder: { _, _ in (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled)) }
        )
        session.restore()

        await session.performSignIn {
            await session.changeServer(to: .custom(Self.otherServer))
            throw APIError.transport(code: .timedOut)
        }

        #expect(session.signInError == nil)
    }

    @Test("a late signup-availability answer from the old server doesn't overwrite the new one's")
    func lateSignupAvailability() async throws {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let oldServerStarted = DispatchSemaphore(value: 0)
        let oldServerGate = DispatchSemaphore(value: 0)

        let stubToken = ConcurrentStubURLProtocol.register { request in
            if request.url?.host == "stub.timehex.test" {
                oldServerStarted.signal()
                _ = oldServerGate.wait(timeout: .now() + 10)
                return (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            }
            return (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityDisabled))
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

        let oldCheck = Task { await session.loadSignupAvailability() }
        #expect(await wait(for: oldServerStarted))

        await session.changeServer(to: .custom(Self.otherServer))
        #expect(session.signupAvailability == .disabled)

        oldServerGate.signal()
        await oldCheck.value

        #expect(session.signupAvailability == .disabled)
    }

    // MARK: - SEC2-8: the token goes only where it is needed

    @Test("the anonymous auth routes never carry the device token")
    func anonymousRoutesSendNoToken() async throws {
        let api = StubbedAPI(deviceToken: "secret-key") { request, _ in
            switch request.stubPath {
            case "/api/auth/signup" where request.httpMethod == "GET":
                (.stub(status: 200), Fixtures.data(Fixtures.signupAvailabilityEnabled))
            case "/api/auth/providers":
                (.stub(status: 200), Fixtures.data(#"{"Google":false,"Apple":false,"Email":true,"Turnstile":false}"#))
            case "/api/email/completeVerification":
                (.stub(status: 200), Fixtures.data(Fixtures.verificationComplete))
            case "/api/bucket/all":
                (.stub(status: 200), Fixtures.data(Fixtures.buckets))
            default:
                (.stub(status: 200), Fixtures.data(Fixtures.deviceTokenSuccess))
            }
        }
        defer { api.finish() }

        _ = try await api.client.signupAvailability()
        _ = try await api.client.authProviders()
        _ = try await api.client.createDeviceToken(email: "a@example.test", password: "p", deviceName: "d")
        _ = try await api.client.signUp(
            username: "u", email: "a@example.test", password: "p", timezone: "UTC", deviceName: "d"
        )
        _ = try await api.client.signInWithApple(
            AppleCredential(identityToken: "t", rawNonce: "n"), timezone: "UTC", deviceName: "d"
        )
        _ = try await api.client.completeEmailVerification(token: "v")
        _ = try await api.client.buckets()

        let requests = api.requests
        #expect(requests.count == 7)
        #expect(requests.dropLast().allSatisfy { $0.value(forHTTPHeaderField: "Authorization") == nil })
        // An ordinary authenticated read still carries it.
        #expect(requests.last?.value(forHTTPHeaderField: "Authorization") == "secret-key")
    }

    @Test("a 401 on a request that carried no token doesn't fire the sign-out hook")
    func anonymousUnauthorizedIsNotASignOut() async {
        let fired = Flag()
        let api = StubbedAPI(
            deviceToken: "secret-key",
            onUnauthorized: { _ in fired.set() },
            respond: { _, _ in (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError)) }
        )
        defer { api.finish() }

        _ = try? await api.client.signupAvailability()

        #expect(!fired.isSet)
    }

    @Test("a verification link from another server is refused, not redeemed here")
    func verificationLinkFromAnotherServer() async throws {
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.verificationComplete))
        })
        session.restore()

        try await session.handleIncomingURL(#require(URL(string: "https://timehex.net/verifyemail?token=foreign")))

        #expect(recorder.requests.isEmpty)
        #expect(session.verificationError?.contains("timehex.net") == true)
        #expect(session.verificationError?.contains("stub.timehex.test") == true)
        // Named by its server, not by its path or token.
        #expect(session.verificationError?.contains("/verifyemail") == false)
        #expect(session.verificationError?.contains("foreign") == false)
    }

    @Test("redirects are followed only within the request's origin")
    func redirectOrigin() throws {
        let base = try #require(URL(string: "https://timehex.net/api/flow/current"))
        #expect(try RedirectGuard.isSameOrigin(base, #require(URL(string: "https://timehex.net/api/other"))))
        #expect(try RedirectGuard.isSameOrigin(base, #require(URL(string: "https://TimeHex.net:443/api"))))
        #expect(try !RedirectGuard.isSameOrigin(base, #require(URL(string: "http://timehex.net/api/flow/current"))))
        #expect(try !RedirectGuard.isSameOrigin(base, #require(URL(string: "https://evil.example/api"))))
        #expect(try !RedirectGuard.isSameOrigin(base, #require(URL(string: "https://timehex.net:8443/api"))))
    }

    // MARK: - SEC2-7: the token stays on this device

    @Test("the Keychain item is ThisDeviceOnly, including one rewritten in place")
    func keychainAccessibility() throws {
        let service = "net.timehex.tests.\(UUID().uuidString)"
        let store = KeychainDeviceTokenStore(service: service, accessGroup: nil)
        defer { try? store.clear() }

        try store.save(DeviceToken(key: "first", apiKeyId: 1))
        #expect(Self.accessibility(service: service) == kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String)

        try store.save(DeviceToken(key: "second", apiKeyId: 2))
        #expect(Self.accessibility(service: service) == kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String)
        #expect(store.load()?.key == "second")

        try store.clear()
        #expect(store.load() == nil)
    }

    private static func accessibility(service: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: "default",
            kSecReturnAttributes as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let attributes = item as? [String: Any]
        else {
            return nil
        }
        return attributes[kSecAttrAccessible as String] as? String
    }
}
