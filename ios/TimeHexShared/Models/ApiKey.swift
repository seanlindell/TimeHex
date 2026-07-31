//
//  ApiKey.swift
//  TimeHex
//

import Foundation

/// An issued API key / device token, from `GET /api/user/apikeys`.
///
/// Mirrors `shared/types/view/ApiKeyView.ts`. The key material itself is never
/// returned here — only `NewApiKey` carries it, exactly once, at creation.
nonisolated struct ApiKey: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    /// The device label supplied when the token was minted.
    let name: String
    let permission: Permission
    /// Epoch **milliseconds** — the one timestamp in the API written with
    /// JavaScript's `Date.now()` rather than in seconds.
    let createdAt: Double

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case name = "Name"
        case permission = "Permission"
        case createdAt = "CreatedAt"
    }

    var createdDate: Date {
        Epoch.date(milliseconds: createdAt)
    }

    enum Permission: String, Decodable, Sendable {
        case readOnly = "read_only"
        case edit
    }
}

/// Result of `POST /api/auth/token`: the device token, returned once.
///
/// Mirrors `shared/types/view/NewApiKeyView.ts`. `Key` is the raw value to send
/// in the `Authorization` header; `Id` is what `user/deleteApiKey` needs in
/// order to revoke it at sign-out, so both must be persisted.
nonisolated struct NewApiKey: Decodable, Hashable, Sendable {
    let id: Int
    let key: String

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case key = "Key"
    }
}
