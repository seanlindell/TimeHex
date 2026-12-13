//
//  APIClient.swift
//  TimeHex
//

import Foundation

/// Retry behaviour for transient failures.
///
/// Only ever applied to GETs (see `APIClient.send`): every mutating endpoint in
/// TimeHex is non-idempotent, so a blind retry of `flow/new` or `entry/create`
/// can silently duplicate a record.
nonisolated struct RetryPolicy: Sendable {
    /// Retries *after* the initial attempt. Zero disables retrying.
    let maxRetries: Int
    /// First backoff interval; each subsequent wait doubles it.
    let baseDelay: Duration

    static let `default` = RetryPolicy(maxRetries: 2, baseDelay: .milliseconds(400))
    static let none = RetryPolicy(maxRetries: 0, baseDelay: .zero)
}

/// Thin URLSession wrapper over the TimeHex REST API.
///
/// Responsibilities are deliberately narrow: build the URL, attach the
/// `Authorization` header, map transport/status failures onto `APIError`, and
/// decode. Business logic belongs in the callers.
final nonisolated class APIClient: @unchecked Sendable {
    /// Supplies the stored device token, or nil when signed out.
    private let tokenProvider: @Sendable () -> String?
    /// Invoked once per 401 so the session layer can tear down and show
    /// sign-in. Handed the token the rejected request carried, so the session
    /// can tell a dead credential from one it has since replaced: a 401 that
    /// lands after the user signed back in is about the old key, not the new.
    private let onUnauthorized: @Sendable (_ rejectedToken: String) async -> Void
    private let session: URLSession
    private let retryPolicy: RetryPolicy
    private let decoder: JSONDecoder

    let environment: APIEnvironment

    init(
        environment: APIEnvironment = .default,
        session: URLSession = .shared,
        retryPolicy: RetryPolicy = .default,
        tokenProvider: @escaping @Sendable () -> String? = { nil },
        onUnauthorized: @escaping @Sendable (_ rejectedToken: String) async -> Void = { _ in }
    ) {
        self.environment = environment
        self.session = session
        self.retryPolicy = retryPolicy
        self.tokenProvider = tokenProvider
        self.onUnauthorized = onUnauthorized
        decoder = JSONDecoder()
    }

    // MARK: - Requests

    /// GET a JSON body and decode it.
    ///
    /// Note that GET endpoints answer invalid parameters with `null` or `[]` and
    /// HTTP 200 rather than a 4xx, so decode into an optional when "not found"
    /// is a meaningful outcome.
    func get<Response: Decodable>(
        _ path: String,
        query: [URLQueryItem] = [],
        retryPolicy: RetryPolicy? = nil,
        authenticated: Bool = true,
        // Only there so call sites can pin the type (`as: UserTimezone?.self`).
        as _: Response.Type = Response.self
    ) async throws -> Response {
        let request = try makeRequest(
            path: path,
            method: "GET",
            query: query,
            body: nil,
            authenticated: authenticated
        )
        return try await send(request, path: path, retryPolicy: retryPolicy ?? self.retryPolicy)
    }

    /// POST and decode the `ActionResult` envelope every mutating endpoint returns.
    ///
    /// A non-throwing return does **not** mean the action happened — check
    /// `ActionResult.success`.
    @discardableResult
    func post<Response: Decodable>(
        _ path: String,
        body: (any Encodable)? = nil,
        authenticated: Bool = true,
        expecting _: Response.Type = NoResponseObject.self
    ) async throws -> ActionResult<Response> {
        let data = try body.map { try JSONEncoder().encode($0) }
        let request = try makeRequest(
            path: path,
            method: "POST",
            query: [],
            body: data,
            authenticated: authenticated
        )
        return try await send(request, path: path, retryPolicy: .none)
    }

    // MARK: - Plumbing

    /// - Parameter authenticated: false for the routes that work without an
    ///   account (signup, sign-in, the verification link, the capability
    ///   checks). They have no use for the device token, and sending it would
    ///   hand a long-lived credential to a route that never asked for it — or,
    ///   on `auth/apple`, turn a sign-in into an account link.
    private func makeRequest(
        path: String,
        method: String,
        query: [URLQueryItem],
        body: Data?,
        authenticated: Bool
    ) throws -> URLRequest {
        let trimmed = path.hasPrefix("/") ? String(path.dropFirst()) : path
        let base = environment.baseURL.appendingPathComponent("api").appendingPathComponent(trimmed)

        guard var components = URLComponents(url: base, resolvingAgainstBaseURL: false) else {
            throw APIError.invalidURL(path)
        }
        if !query.isEmpty {
            components.queryItems = query
        }
        guard let url = components.url else {
            throw APIError.invalidURL(path)
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        // The API expects the raw key, with no "Bearer " prefix
        // (see `authorizeRequest` and the API documentation page).
        if authenticated, let token = tokenProvider() {
            request.setValue(token, forHTTPHeaderField: "Authorization")
        }
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return request
    }

    private func send<Response: Decodable>(
        _ request: URLRequest,
        path: String,
        retryPolicy: RetryPolicy
    ) async throws -> Response {
        var attempt = 0

        while true {
            do {
                let data = try await perform(request)
                return try decode(data, path: path)
            } catch let error as APIError {
                let retriesLeft = attempt < retryPolicy.maxRetries
                guard error.isTransient, retriesLeft else { throw error }

                // Exponential backoff: 400ms, 800ms, ... A cancelled caller
                // (a SwiftUI `.task` torn down by navigation, a released
                // pull-to-refresh) ends here with `CancellationError` rather
                // than sending another request nobody is waiting for.
                let delay = retryPolicy.baseDelay * Int(pow(2.0, Double(attempt)))
                if delay > .zero {
                    try await Task.sleep(for: delay)
                }
                try Task.checkCancellation()
                attempt += 1
            }
        }
    }

    private func perform(_ request: URLRequest) async throws -> Data {
        let data: Data
        let response: URLResponse

        do {
            (data, response) = try await session.data(for: request, delegate: RedirectGuard.shared)
        } catch let error as URLError {
            // URLSession reports a cancelled task as `.cancelled`. That is the
            // caller going away, not the server being unreachable, and callers
            // tell the two apart by type: an `APIError` puts an error banner
            // on screen, a `CancellationError` is ignored.
            if error.code == .cancelled || Task.isCancelled {
                throw CancellationError()
            }
            throw APIError.transport(code: error.code)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw APIError.transport(code: .unknown)
        }

        guard let http = response as? HTTPURLResponse else {
            throw APIError.transport(code: .badServerResponse)
        }

        switch http.statusCode {
        case 200 ... 299:
            return data
        case 401:
            // Only a request that carried a token can have had it rejected; a
            // 401 on an anonymous route says nothing about the stored one.
            if let sent = request.value(forHTTPHeaderField: "Authorization") {
                await onUnauthorized(sent)
            }
            throw APIError.unauthorized
        case 403:
            // Two different rejections share this status, so the body's
            // `data.code` decides. Anything unrecognised (including an empty
            // body) stays the read-only-key case it has always been.
            throw Self.forbiddenError(from: data)
        default:
            throw APIError.http(status: http.statusCode, body: String(data: data, encoding: .utf8))
        }
    }

    private static func forbiddenError(from data: Data) -> APIError {
        guard let body = try? JSONDecoder().decode(ForbiddenBody.self, from: data),
              let payload = body.data, payload.code == "account_suspended"
        else {
            return .readOnlyKey
        }

        // Epoch milliseconds on the wire, matching every other timestamp the
        // API sends.
        return .accountSuspended(until: payload.suspendedUntil.map { Date(timeIntervalSince1970: $0 / 1000) })
    }

    private func decode<Response: Decodable>(_ data: Data, path: String) throws -> Response {
        // A few endpoints answer with a bare `null`, which is valid JSON but not
        // a valid `T` unless the caller asked for an optional.
        if data.isEmpty, let empty = NoResponseObject() as? Response {
            return empty
        }
        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw APIError.decoding(path: path, description: String(describing: error))
        }
    }
}

/// Refuses any redirect that leaves the origin the request was sent to.
///
/// `URLSession` follows redirects on its own and carries the request's headers
/// with it, `Authorization` included. A TimeHex server never redirects an API
/// call, so one that points at another host, port or scheme — a captive
/// portal, a misconfigured proxy, an `https` → `http` downgrade — would only
/// hand the device token (or a sign-in password) to somebody else. The
/// redirect response itself is delivered instead, which surfaces as
/// `APIError.http` with its 3xx status.
final nonisolated class RedirectGuard: NSObject, URLSessionTaskDelegate, Sendable {
    static let shared = RedirectGuard()

    /// The completion-handler form, not the async one: the compiler crashes
    /// emitting the Objective-C thunk for an async override of this method.
    func urlSession(
        _: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        guard let from = task.originalRequest?.url ?? response.url,
              let destination = request.url,
              Self.isSameOrigin(from, destination)
        else {
            completionHandler(nil)
            return
        }
        completionHandler(request)
    }

    /// Scheme, host and port all match, with the scheme's default port filled
    /// in so `https://host` and `https://host:443` are one origin.
    static func isSameOrigin(_ lhs: URL, _ rhs: URL) -> Bool {
        guard let lhsScheme = lhs.scheme?.lowercased(), let rhsScheme = rhs.scheme?.lowercased(),
              let lhsHost = lhs.host?.lowercased(), let rhsHost = rhs.host?.lowercased()
        else {
            return false
        }
        return lhsScheme == rhsScheme
            && lhsHost == rhsHost
            && (lhs.port ?? defaultPort(lhsScheme)) == (rhs.port ?? defaultPort(rhsScheme))
    }

    private static func defaultPort(_ scheme: String) -> Int? {
        switch scheme {
        case "https": 443
        case "http": 80
        default: nil
        }
    }
}

/// The h3 error body for a 403, as far as we care. Decoded leniently on
/// purpose — a 403 has to map to *some* error even when it came from a proxy
/// that never saw our JSON.
private struct ForbiddenBody: Decodable {
    let data: ForbiddenPayload?
}

private struct ForbiddenPayload: Decodable {
    let code: String?
    let suspendedUntil: Double?
}
