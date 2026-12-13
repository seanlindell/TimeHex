//
//  APIClientTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #70 acceptance: the client fetches `bucket/all`, and the 401 path is covered.
@Suite("API client")
struct APIClientTests {
    @Test("fetches and decodes bucket/all")
    func fetchesBuckets() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.buckets))
        }
        defer { api.finish() }

        let buckets = try await api.client.buckets()

        #expect(buckets.count == 2)
        #expect(buckets[0].name == "Deep Work")
    }

    @Test("builds the URL as baseURL + /api/ + path")
    func buildsURL() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.buckets))
        }
        defer { api.finish() }

        _ = try await api.client.buckets()

        #expect(api.requests.first?.url?.absoluteString == "https://stub.timehex.test/api/bucket/all")
    }

    @Test("sends the device token raw, with no Bearer prefix")
    func sendsRawAuthorizationHeader() async throws {
        let api = StubbedAPI(deviceToken: "abc-123") { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.buckets))
        }
        defer { api.finish() }

        _ = try await api.client.buckets()

        // `authorizeRequest` hashes the header value as-is; "Bearer abc-123"
        // would hash to something that matches no key and 401.
        #expect(api.requests.first?.value(forHTTPHeaderField: "Authorization") == "abc-123")
    }

    @Test("omits the Authorization header when signed out")
    func omitsAuthorizationWhenSignedOut() async throws {
        let api = StubbedAPI(deviceToken: nil) { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.buckets))
        }
        defer { api.finish() }

        _ = try await api.client.buckets()

        #expect(api.requests.first?.value(forHTTPHeaderField: "Authorization") == nil)
    }

    // MARK: - Error mapping

    @Test("401 throws .unauthorized and triggers the sign-out hook")
    func unauthorizedTriggersSignOut() async throws {
        let signOutCalled = Flag()
        let api = StubbedAPI(
            deviceToken: "revoked",
            onUnauthorized: { _ in signOutCalled.set() },
            respond: { _, _ in (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError)) }
        )
        defer { api.finish() }

        await #expect(throws: APIError.unauthorized) {
            _ = try await api.client.buckets()
        }
        #expect(signOutCalled.isSet)
    }

    @Test("403 maps to the read-only-key error")
    func readOnlyKey() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 403), Data())
        }
        defer { api.finish() }

        await #expect(throws: APIError.readOnlyKey) {
            _ = try await api.client.deleteApiKey(id: 1)
        }
    }

    @Test("a suspended-account 403 carries the expiry and never signs the user out")
    func accountSuspended() async throws {
        let signOutCalled = Flag()
        let api = StubbedAPI(
            deviceToken: "valid",
            onUnauthorized: { _ in signOutCalled.set() },
            respond: { _, _ in (.stub(status: 403), Fixtures.data(Fixtures.suspendedError)) }
        )
        defer { api.finish() }

        let expected = APIError.accountSuspended(until: Date(timeIntervalSince1970: 1_788_000_000))
        await #expect(throws: expected) {
            _ = try await api.client.buckets()
        }

        // Signing out here would send the user to the sign-in screen, where
        // signing in succeeds and the very next call 403s again.
        #expect(!signOutCalled.isSet)
    }

    @Test("other statuses carry the code and body")
    func httpError() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 500), Data("boom".utf8))
        }
        defer { api.finish() }

        await #expect(throws: APIError.http(status: 500, body: "boom")) {
            _ = try await api.client.buckets()
        }
    }

    @Test("a transport failure maps to .transport")
    func transportError() async throws {
        let api = StubbedAPI { _, _ in
            throw URLError(.notConnectedToInternet)
        }
        defer { api.finish() }

        await #expect(throws: APIError.transport(code: .notConnectedToInternet)) {
            _ = try await api.client.buckets()
        }
    }

    @Test("a body that doesn't match the model reports the endpoint path")
    func decodingError() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 200), Data(#"{"unexpected": true}"#.utf8))
        }
        defer { api.finish() }

        let error = await #expect(throws: APIError.self) {
            _ = try await api.client.buckets()
        }

        guard case let .decoding(path, _) = error else {
            Issue.record("expected a decoding error, got \(String(describing: error))")
            return
        }
        #expect(path == "bucket/all")
    }

    @Test("an error body is never mistaken for an ActionResult")
    func errorBodyIsNotAnActionResult() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError))
        }
        defer { api.finish() }

        // The 401 body is shaped `{error, statusCode, message}`. Reaching the
        // decoder at all would be the bug; status mapping must come first.
        await #expect(throws: APIError.unauthorized) {
            _ = try await api.client.updateTimezone(name: "America/Chicago")
        }
    }

    // MARK: - Retry policy

    @Test("a GET retries a transient failure and then succeeds")
    func retriesTransientGet() async throws {
        let api = StubbedAPI(retryPolicy: RetryPolicy(maxRetries: 2, baseDelay: .zero)) { _, attempt in
            attempt == 0
                ? (.stub(status: 503), Data())
                : (.stub(status: 200), Fixtures.data(Fixtures.buckets))
        }
        defer { api.finish() }

        let buckets = try await api.client.buckets()

        #expect(buckets.count == 2)
        #expect(api.requestCount == 2)
    }

    @Test("retries stop at the configured limit")
    func retryLimit() async throws {
        let api = StubbedAPI(retryPolicy: RetryPolicy(maxRetries: 2, baseDelay: .zero)) { _, _ in
            (.stub(status: 503), Data())
        }
        defer { api.finish() }

        await #expect(throws: APIError.http(status: 503, body: "")) {
            _ = try await api.client.buckets()
        }
        // The initial attempt plus two retries.
        #expect(api.requestCount == 3)
    }

    @Test("a 4xx is not retried")
    func doesNotRetryClientErrors() async {
        let api = StubbedAPI(retryPolicy: RetryPolicy(maxRetries: 2, baseDelay: .zero)) { _, _ in
            (.stub(status: 404), Data())
        }
        defer { api.finish() }

        _ = try? await api.client.buckets()

        #expect(api.requestCount == 1)
    }

    @Test("a POST is never retried, even on a transient failure")
    func doesNotRetryPosts() async {
        let api = StubbedAPI(retryPolicy: RetryPolicy(maxRetries: 3, baseDelay: .zero)) { _, _ in
            (.stub(status: 503), Data())
        }
        defer { api.finish() }

        // Retrying a mutating endpoint could duplicate a flow or an entry.
        _ = try? await api.client.updateTimezone(name: "America/Chicago")

        #expect(api.requestCount == 1)
    }

    // MARK: - Request bodies

    @Test("POST sends a JSON body and content type")
    func postsJSONBody() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
        }
        defer { api.finish() }

        _ = try await api.client.updateTimezone(name: "America/Chicago")

        let request = try #require(api.requests.first)
        #expect(request.httpMethod == "POST")
        #expect(request.value(forHTTPHeaderField: "Content-Type") == "application/json")
        #expect(request.jsonBody?["timezoneName"] as? String == "America/Chicago")
    }

    @Test("user/timezone decodes a bare null body as nil")
    func nullTimezone() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 200), Data("null".utf8))
        }
        defer { api.finish() }

        let timezone = try await api.client.userTimezone()

        #expect(timezone == nil)
    }

    // MARK: - Error classification

    @Test("offline is distinguishable from other failures")
    func offlineClassification() {
        #expect(APIError.transport(code: .notConnectedToInternet).isOffline)
        #expect(APIError.transport(code: .timedOut).isOffline == false)
        #expect(APIError.unauthorized.isOffline == false)
    }

    @Test("only recoverable failures are marked transient")
    func transientClassification() {
        #expect(APIError.http(status: 503, body: nil).isTransient)
        #expect(APIError.http(status: 429, body: nil).isTransient)
        #expect(APIError.transport(code: .timedOut).isTransient)
        #expect(APIError.http(status: 404, body: nil).isTransient == false)
        #expect(APIError.unauthorized.isTransient == false)
        #expect(APIError.accountSuspended(until: nil).isTransient == false)
        #expect(APIError.decoding(path: "x", description: "y").isTransient == false)
    }
}

/// Minimal thread-safe boolean for asserting a callback fired.
final class Flag: @unchecked Sendable {
    private let lock = NSLock()
    private var value = false

    func set() {
        lock.withLock { value = true }
    }

    var isSet: Bool {
        lock.withLock { value }
    }
}
