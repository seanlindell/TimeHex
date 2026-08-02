//
//  SignupAvailability.swift
//  TimeHex
//

import Foundation

/// Public capability returned by `GET /api/auth/signup`.
nonisolated struct SignupAvailability: Decodable, Equatable, Sendable {
    let enabled: Bool

    enum CodingKeys: String, CodingKey {
        case enabled = "Enabled"
    }
}
