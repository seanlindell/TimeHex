//
//  APIError.swift
//  TimeHex
//

import Foundation

/// Everything a request can fail with.
///
/// The TimeHex API only uses HTTP status for *transport* problems; a rejected
/// action (bad input, missing record) comes back as HTTP 200 with
/// `ActionResult.Success == false`. So an `ActionResult` call that doesn't throw
/// has not necessarily succeeded — check `success`.
nonisolated enum APIError: Error, Equatable {
    /// Missing, invalid, or revoked credentials. The only correct response is
    /// to sign the user out: the stored device token will never start working
    /// again. An invalid API key falls through to the server's session check
    /// and still surfaces as 401, so this covers a revoked token too.
    case unauthorized
    /// The device token is read-only and the request was mutating. Device
    /// tokens are minted with `edit`, so in practice this means the user
    /// pasted a read-only key or the token was replaced server-side.
    case readOnlyKey
    /// The account has been suspended server-side. Deliberately *not*
    /// `.unauthorized`: the credentials are fine, so signing out and back in
    /// would succeed and then fail again on the next call — an endless loop.
    /// `until` is when the suspension lapses, when the server said.
    case accountSuspended(until: Date?)
    /// Any other non-2xx response.
    case http(status: Int, body: String?)
    /// Connectivity failure — offline, DNS, timeout, TLS.
    case transport(code: URLError.Code)
    /// The body didn't match the model. Carries the endpoint path because the
    /// underlying `DecodingError` alone rarely says which call broke.
    case decoding(path: String, description: String)
    case invalidURL(String)

    /// Whether retrying the identical request could plausibly succeed.
    ///
    /// Deliberately excludes 4xx: a rejected request stays rejected, and
    /// retrying a mutating call risks duplicating a flow or an entry.
    var isTransient: Bool {
        switch self {
        case let .transport(code):
            switch code {
            case .timedOut, .networkConnectionLost, .cannotConnectToHost,
                 .dnsLookupFailed, .notConnectedToInternet, .cannotFindHost:
                true
            default:
                false
            }
        case let .http(status, _):
            status == 408 || status == 429 || (500 ... 599).contains(status)
        case .unauthorized, .readOnlyKey, .accountSuspended, .decoding, .invalidURL:
            false
        }
    }

    /// Whether the app is offline, as opposed to the server being unhappy.
    /// Drives the "you're offline" state; true offline queuing is Phase 8.
    var isOffline: Bool {
        if case let .transport(code) = self {
            return code == .notConnectedToInternet || code == .dataNotAllowed
        }
        return false
    }

    /// `clock` is the last known one: a suspended account's settings can't be
    /// read, and with nobody signed in it is the device's.
    static func suspensionMessage(until: Date, clock: ClockFormat = .cached()) -> String {
        let formatter = DateFormatter()
        formatter.locale = clock.locale()
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        return "This account is suspended until \(formatter.string(from: until))."
    }

    /// Copy safe to show a user. Deliberately vague about server internals.
    var userMessage: String {
        switch self {
        case .unauthorized:
            "Your session has expired. Please sign in again."
        case .readOnlyKey:
            "This device is signed in with a read-only key and can't make changes."
        case let .accountSuspended(until):
            if let until {
                Self.suspensionMessage(until: until)
            } else {
                "This account is suspended."
            }
        case .http:
            "TimeHex ran into a problem. Please try again."
        case let .transport(code):
            code == .notConnectedToInternet || code == .dataNotAllowed
                ? "You're offline. Check your connection and try again."
                : "Couldn't reach TimeHex. Please try again."
        case .decoding:
            "TimeHex sent something this version of the app didn't understand."
        case .invalidURL:
            "That server address isn't valid."
        }
    }
}

/// Lets anything that only knows `Error` — Siri and Shortcuts reading an App
/// Intent's failure, an alert built from `localizedDescription` — say the same
/// thing the app's own screens do, rather than
/// "The operation couldn't be completed. (TimeHex.APIError error 5.)".
extension APIError: LocalizedError {
    var errorDescription: String? {
        userMessage
    }
}
