//
//  StubURLProtocol.swift
//  TimeHexTests
//

import Foundation
@testable import TimeHex

/// `URLProtocol` that answers requests from a per-instance handler, so
/// `APIClient` can be tested without a server.
///
/// The handler is keyed by a token carried in a custom header rather than held
/// in a single global, so tests running in parallel (Swift Testing's default)
/// can't steal each other's stubs.
final class StubURLProtocol: URLProtocol {
    typealias Handler = @Sendable (URLRequest) throws -> (HTTPURLResponse, Data)

    static let tokenHeader = "X-Stub-Token"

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

        do {
            let (response, data) = try handler(request)
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
}

/// Wires a stubbed `APIClient` and tears the stub down when the test ends.
struct StubbedAPI {
    let client: APIClient
    /// Every request the stub saw, in order.
    private let recorder: RequestRecorder
    private let token: String
    private let concurrent: Bool

    /// - Parameters:
    ///   - retryPolicy: defaults to no retries so failure tests don't sleep.
    ///   - concurrent: runs the handler off CFNetwork's protocol queue so a
    ///     test can hold one response while sibling requests complete.
    ///   - respond: builds the response for each request.
    init(
        environment: APIEnvironment = .custom(URL(string: "https://stub.timehex.test")!),
        deviceToken: String? = nil,
        retryPolicy: RetryPolicy = .none,
        concurrent: Bool = false,
        onUnauthorized: @escaping @Sendable (String) async -> Void = { _ in },
        respond: @escaping @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data)
    ) {
        let recorder = RequestRecorder()
        self.recorder = recorder
        self.concurrent = concurrent

        let configuration = URLSessionConfiguration.ephemeral
        if concurrent {
            token = ConcurrentStubURLProtocol.register { request in
                let attempt = recorder.record(request)
                return try respond(request, attempt)
            }
            configuration.protocolClasses = [ConcurrentStubURLProtocol.self]
            configuration.httpAdditionalHeaders = [ConcurrentStubURLProtocol.tokenHeader: token]
        } else {
            token = StubURLProtocol.register { request in
                let attempt = recorder.record(request)
                return try respond(request, attempt)
            }
            configuration.protocolClasses = [StubURLProtocol.self]
            // Tags every request from this session so the stub can find its handler.
            configuration.httpAdditionalHeaders = [StubURLProtocol.tokenHeader: token]
        }

        client = APIClient(
            environment: environment,
            session: URLSession(configuration: configuration),
            retryPolicy: retryPolicy,
            tokenProvider: { deviceToken },
            onUnauthorized: onUnauthorized
        )
    }

    var requests: [URLRequest] {
        recorder.requests
    }

    var requestCount: Int {
        recorder.requests.count
    }

    func finish() {
        if concurrent {
            ConcurrentStubURLProtocol.unregister(token)
        } else {
            StubURLProtocol.unregister(token)
        }
    }
}

/// Thread-safe request log — the stub handler runs off the test's thread.
final class RequestRecorder: @unchecked Sendable {
    private let lock = NSLock()
    private var storage: [URLRequest] = []

    /// Appends and returns the zero-based attempt index for this request.
    func record(_ request: URLRequest) -> Int {
        lock.withLock {
            storage.append(request)
            return storage.count - 1
        }
    }

    var requests: [URLRequest] {
        lock.withLock { storage }
    }
}

extension HTTPURLResponse {
    static func stub(status: Int, url: URL = URL(string: "https://stub.timehex.test")!) -> HTTPURLResponse {
        HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil)!
    }
}

extension URLRequest {
    /// The path a request was sent to, e.g. `/api/flow/new`.
    var stubPath: String {
        url?.path ?? ""
    }

    /// The decoded JSON body.
    ///
    /// Reads `httpBodyStream` rather than `httpBody`, because `URLProtocol`
    /// hands the body over as a stream and leaves `httpBody` nil.
    var jsonBody: [String: Any]? {
        guard let stream = httpBodyStream else { return nil }
        return try? JSONSerialization.jsonObject(with: Data(reading: stream)) as? [String: Any]
    }
}

extension Data {
    /// Drains a request body stream, which is how `URLProtocol` exposes it.
    init(reading stream: InputStream) {
        self.init()
        stream.open()
        defer { stream.close() }

        let size = 4096
        var buffer = [UInt8](repeating: 0, count: size)
        while stream.hasBytesAvailable {
            let read = stream.read(&buffer, maxLength: size)
            if read <= 0 {
                break
            }
            append(buffer, count: read)
        }
    }
}
