//
//  ServerProbe.swift
//  TimeHex
//

import Foundation

/// Checks that an address is a TimeHex server before the app commits to it.
///
/// Without this, a typo or a URL that happens to belong to something else is
/// only discovered at the next sign-in attempt, as an error about credentials.
/// `GET /api/auth/signup` is the right probe: it is public, cheap, has no side
/// effects, and its body is TimeHex-shaped enough that decoding it doubles as
/// "yes, this is one of ours".
nonisolated struct ServerProbe: Sendable {
    nonisolated enum Outcome: Equatable, Sendable {
        /// A TimeHex server answered. `signupEnabled` is a useful by-product:
        /// the sign-in screen wants it anyway.
        case reachable(signupEnabled: Bool)
        /// Nothing answered, or the server is having a bad day. Retrying the
        /// same address may work.
        case unreachable(APIError)
        /// Something answered, but it isn't TimeHex. Retrying won't help.
        case notTimeHex
        /// A TimeHex server this app doesn't fit; `server` is its display name.
        case incompatible(VersionMismatch, server: String)

        var message: String {
            switch self {
            case .reachable:
                ""
            case let .unreachable(error):
                error.isOffline
                    ? "You're offline. Check your connection and try again."
                    : "Couldn't reach that server. Check the address and that it's running."
            case .notTimeHex:
                "That address answered, but it isn't a TimeHex server."
            case let .incompatible(mismatch, server):
                mismatch.message(server: server)
            }
        }
    }

    private let session: URLSession

    /// - Parameter session: injected for tests; the default is short-timeout and
    ///   uncached, because a wrong address should fail while the user is still
    ///   looking at the field.
    init(session: URLSession = ServerProbe.probeSession) {
        self.session = session
    }

    /// One session for every probe. A `URLSession` keeps itself alive until it
    /// is invalidated, so building a new one per attempt would leak one for
    /// each address the user tries.
    static let probeSession: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 10
        configuration.waitsForConnectivity = false
        return URLSession(configuration: configuration)
    }()

    func check(_ url: URL) async -> Outcome {
        // No token and no retries: this is a liveness check, and a wrong
        // address shouldn't cost three timeouts before it says so.
        let client = APIClient(environment: .custom(url), session: session, retryPolicy: .none)

        do {
            let availability = try await client.signupAvailability()
            // A version that can't be read doesn't stand in the way
            // (`SessionStore.checkServerVersion`).
            if let mismatch = await (try? client.serverVersion())?.mismatch {
                return .incompatible(mismatch, server: client.environment.displayName)
            }
            return .reachable(signupEnabled: availability.enabled)
        } catch let error as APIError {
            return outcome(for: error)
        } catch {
            return .notTimeHex
        }
    }

    private func outcome(for error: APIError) -> Outcome {
        switch error {
        case .transport:
            .unreachable(error)
        case let .http(status, _):
            // A TimeHex server that is up but unhealthy answers 5xx; anything
            // else — a 404, a login wall, some other app entirely — means the
            // address is wrong rather than temporarily unhappy.
            (500 ... 599).contains(status) ? .unreachable(error) : .notTimeHex
        case .decoding, .unauthorized, .readOnlyKey, .accountSuspended, .invalidURL:
            .notTimeHex
        }
    }
}
