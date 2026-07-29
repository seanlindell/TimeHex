//
//  APIClient+Endpoints.swift
//  TimeHex
//

import Foundation

/// Typed accessors for the endpoints the M2/M3 screens need, so callers never
/// hand-write a path. Grouped to match `server/api/`.
extension APIClient {
    // MARK: - Auth

    /// Exchanges credentials for a long-lived device token.
    ///
    /// Rate-limited per IP and per email; a throttled attempt comes back as
    /// `success == false` with a "Rate limit exceeded" message, not HTTP 429,
    /// so check `ActionResult.isRateLimited` before blaming the password.
    func createDeviceToken(email: String, password: String, deviceName: String) async throws -> ActionResult<NewApiKey> {
        try await post(
            "auth/token",
            body: DeviceTokenRequest(email: email, password: password, deviceName: deviceName),
            expecting: NewApiKey.self
        )
    }

    /// Exchanges a verified Apple identity token for a device token.
    ///
    /// `nonce` is the **raw** nonce; the server compares its SHA-256 against the
    /// identity token's `nonce` claim, so passing the already-hashed value fails
    /// verification. Apple only ever supplies `fullName` on the first
    /// authorization for an account, so it is nil on every later sign-in.
    func signInWithApple(
        identityToken: String,
        nonce: String,
        fullName: String?,
        deviceName: String
    ) async throws -> ActionResult<NewApiKey> {
        try await post(
            "auth/apple",
            body: AppleSignInRequest(
                identityToken: identityToken,
                nonce: nonce,
                fullName: fullName,
                deviceName: deviceName
            ),
            expecting: NewApiKey.self
        )
    }

    /// Revokes a device token by its id. Used at sign-out.
    func deleteApiKey(id: Int) async throws -> ActionResult<NoResponseObject> {
        try await post("user/deleteApiKey", body: IdRequest(id: id))
    }

    func apiKeys() async throws -> [ApiKey] {
        try await get("user/apikeys")
    }

    // MARK: - Buckets & tags

    func buckets() async throws -> [Bucket] {
        try await get("bucket/all")
    }

    func deletedBuckets() async throws -> [Bucket] {
        try await get("bucket/alldeleted")
    }

    func tags() async throws -> [Tag] {
        try await get("tag/all")
    }

    // MARK: - Flow & entries

    func currentFlow() async throws -> CurrentFlow {
        try await get("flow/current")
    }

    /// Today's completed entries in the *account* timezone. The running flow is not
    /// included — fetch it separately with `currentFlow()`.
    func todayEntries() async throws -> [Entry] {
        try await get("entry/today")
    }

    // MARK: - Goals

    func goalProgress() async throws -> [GoalProgress] {
        try await get("goal/progress")
    }

    // MARK: - Settings & timezone

    func settings() async throws -> UserSettings {
        try await get("user/settings")
    }

    /// The account's saved timezone. Returns nil when the account has none set.
    func userTimezone() async throws -> UserTimezone? {
        try await get("user/timezone", as: UserTimezone?.self)
    }

    /// Updates the account timezone by IANA name (`America/Chicago`).
    func updateTimezone(name: String) async throws -> ActionResult<NoResponseObject> {
        try await post("user/timezone", body: TimezoneRequest(timezoneName: name))
    }

    func timezoneOptions() async throws -> [TimezoneOption] {
        try await get("utilities/timezones")
    }
}

// MARK: - Request bodies

private struct DeviceTokenRequest: Encodable {
    let email: String
    let password: String
    let deviceName: String
}

private struct AppleSignInRequest: Encodable {
    let identityToken: String
    let nonce: String
    let fullName: String?
    let deviceName: String
}

private struct IdRequest: Encodable {
    let id: Int
}

private struct TimezoneRequest: Encodable {
    let timezoneName: String
}
