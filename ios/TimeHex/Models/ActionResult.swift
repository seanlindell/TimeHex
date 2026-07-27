//
//  ActionResult.swift
//  TimeHex
//

import Foundation

/// Envelope returned by every `POST /api/*` endpoint.
///
/// Mirrors `shared/types/view/ActionResult.ts`. Note that `Success` is a *domain*
/// result, not a transport one: a failed action still arrives as HTTP 200 with
/// `Success == false`, so callers must check this flag rather than relying on
/// the request not throwing.
///
/// `Message` is developer-facing. A few endpoints (`goaloverride/*`,
/// `user/deleteAccount`) put user-facing copy in `ResponseObject` instead.
nonisolated struct ActionResult<Response: Decodable>: Decodable {
    let success: Bool
    let message: String
    /// Null for the many endpoints declared as `ActionResult<null>` server-side.
    let responseObject: Response?

    enum CodingKeys: String, CodingKey {
        case success = "Success"
        case message = "Message"
        case responseObject = "ResponseObject"
    }
}

/// Stand-in for `ActionResult<null>`, whose `ResponseObject` is always null.
nonisolated struct NoResponseObject: Decodable {}

extension ActionResult {
    /// Rate limits are reported as a normal domain failure rather than HTTP 429
    /// (see `auth/token` and `email/startAccountDeletion`), so this is the only
    /// way to tell a throttled request from bad credentials.
    var isRateLimited: Bool {
        !success && message.localizedCaseInsensitiveContains("rate limit exceeded")
    }
}
