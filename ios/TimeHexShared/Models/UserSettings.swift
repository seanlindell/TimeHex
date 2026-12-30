//
//  UserSettings.swift
//  TimeHex
//

import Foundation

/// Account settings from `GET /api/user/settings`.
///
/// Mirrors `shared/types/view/SettingsView.ts`.
nonisolated struct UserSettings: Decodable, Hashable, Sendable {
    let username: String
    let email: String
    let emailVerified: Bool
    let timezoneId: Int
    let entryFillType: EntryFillType
    let goalPercentageCalculationType: PercentageCalculationType
    /// Automatic on a server from before the setting existed.
    let clockFormat: ClockFormat

    enum CodingKeys: String, CodingKey {
        case username = "Username"
        case email = "Email"
        case emailVerified = "EmailVerified"
        case timezoneId = "TimezoneId"
        case entryFillType = "EntryFillType"
        case goalPercentageCalculationType = "GoalPercentageCalculationType"
        case clockFormat = "ClockFormat"
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        username = try container.decode(String.self, forKey: .username)
        email = try container.decode(String.self, forKey: .email)
        emailVerified = try container.decode(Bool.self, forKey: .emailVerified)
        timezoneId = try container.decode(Int.self, forKey: .timezoneId)
        entryFillType = try container.decode(EntryFillType.self, forKey: .entryFillType)
        goalPercentageCalculationType = try container.decode(
            PercentageCalculationType.self,
            forKey: .goalPercentageCalculationType
        )
        clockFormat = try container.decodeIfPresent(ClockFormat.self, forKey: .clockFormat) ?? .automatic
    }

    /// How an entry that crosses midnight is attributed to a day.
    /// Matches the `entry_split_type` enum in `shared/db/schema.ts`.
    enum EntryFillType: String, Decodable, CaseIterable, Sendable {
        /// The whole entry counts toward the day it ended in.
        case endTime = "end_time"
        /// The whole entry counts toward the day it started in.
        case startTime = "start_time"
        /// The entry is split at midnight across both days.
        case splitTime = "split_time"
    }

    /// Matches the `percentage_calculation_type` enum in `shared/db/schema.ts`.
    enum PercentageCalculationType: String, Decodable, CaseIterable, Sendable {
        case weightPerGoal = "weight_per_goal"
        case weightPerMinute = "weight_per_minute"
    }
}

/// The account's saved timezone, from `GET /api/user/timezone`.
///
/// Mirrors `shared/types/view/UserTimezoneView.ts`. `TimezoneName` is an IANA
/// identifier (`America/Chicago`) and is nullable when the account has no
/// timezone set yet.
nonisolated struct UserTimezone: Decodable, Hashable, Sendable {
    let timezoneId: Int
    let timezoneName: String?

    enum CodingKeys: String, CodingKey {
        case timezoneId = "TimezoneId"
        case timezoneName = "TimezoneName"
    }
}

/// One row of the timezone lookup table, from `GET /api/utilities/timezones`.
///
/// Mirrors `shared/types/service/Timezone.ts`.
nonisolated struct TimezoneOption: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    let name: String

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case name = "Name"
    }
}
