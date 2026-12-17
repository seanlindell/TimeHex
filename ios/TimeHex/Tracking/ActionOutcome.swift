import Foundation

/// The domain outcome of a mutating call, flattened so callers can treat a
/// thrown `APIError` and an `ActionResult` with `Success == false` the same way.
nonisolated struct ActionOutcome {
    let success: Bool
    /// Developer-facing for most endpoints, but the closest thing to a
    /// validation message the API offers — see `TrackingStore.run`.
    let message: String
    /// The request may have committed even though no usable answer arrived.
    var isUnconfirmed = false

    static let unconfirmedCreate = ActionOutcome(
        success: false,
        message: "TimeHex couldn't confirm whether the entry was added. Check your entries before adding it again.",
        isUnconfirmed: true
    )

    static func failure(_ error: Error, fallback: String) -> ActionOutcome {
        guard let error = error as? APIError else {
            return ActionOutcome(success: false, message: fallback, isUnconfirmed: true)
        }
        let unconfirmed = switch error {
        // Connection setup failed before a write could reach the server.
        case .transport(.cannotFindHost), .transport(.dnsLookupFailed), .transport(.cannotConnectToHost),
             .transport(.notConnectedToInternet), .transport(.dataNotAllowed), .transport(.secureConnectionFailed),
             .transport(.serverCertificateHasBadDate), .transport(.serverCertificateUntrusted),
             .transport(.serverCertificateHasUnknownRoot), .transport(.serverCertificateNotYetValid),
             .transport(.clientCertificateRejected), .transport(.clientCertificateRequired):
            false
        case .transport, .decoding: true
        case let .http(status, _): status >= 500 || status == 408
        case .unauthorized, .readOnlyKey, .accountSuspended, .invalidURL: false
        }
        return ActionOutcome(success: false, message: error.userMessage, isUnconfirmed: unconfirmed)
    }
}

extension ActionResult {
    var outcome: ActionOutcome {
        ActionOutcome(success: success, message: message)
    }
}
