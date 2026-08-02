//
//  Goal.swift
//  TimeHex
//

import Foundation

/// A goal as `GET /api/goal/all` lists it.
///
/// Mirrors `shared/types/service/Goal.ts`. Only the *active* version of each
/// goal is listed: editing a goal ends the current period and writes a new row,
/// so a goal's `id` changes every time it is saved (see `EditGoal`).
nonisolated struct Goal: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    let name: String
    let code: String
    let color: String
    let userId: Int
    let favorite: Bool
    /// How much this goal counts toward the day's overall percentage. A
    /// Postgres `decimal`, so the wire value is a **string** (`"1"`).
    let weight: Double
    let hash: String?

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case name = "Name"
        case code = "Code"
        case color = "Color"
        case userId = "UserId"
        case favorite = "Favorite"
        case weight = "Weight"
        case hash = "Hash"
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(Int.self, forKey: .id)
        name = try container.decode(String.self, forKey: .name)
        code = try container.decode(String.self, forKey: .code)
        color = try container.decode(String.self, forKey: .color)
        userId = try container.decode(Int.self, forKey: .userId)
        favorite = try container.decode(Bool.self, forKey: .favorite)
        weight = try container.decodeFlexibleDouble(forKey: .weight) ?? 1
        hash = try container.decodeIfPresent(String.self, forKey: .hash)
    }

    init(
        id: Int,
        name: String,
        code: String,
        color: String,
        userId: Int,
        favorite: Bool,
        weight: Double,
        hash: String? = nil
    ) {
        self.id = id
        self.name = name
        self.code = code
        self.color = color
        self.userId = userId
        self.favorite = favorite
        self.weight = weight
        self.hash = hash
    }
}

/// Everything the goal form needs about one goal, from `GET /api/goal/[id]`.
///
/// Mirrors `shared/types/view/EditGoalView.ts`. `buckets` is the goal's bucket
/// ids and may include soft-deleted buckets — the web keeps them selectable for
/// exactly that reason, and dropping them here would silently rewrite the goal
/// on the next save.
nonisolated struct EditGoal: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    let name: String
    let code: String
    /// Already a number on this endpoint, unlike `Goal.weight`, but decoded the
    /// same tolerant way so one server change can't break the form.
    let weight: Double
    let color: String
    let userId: Int
    let favorite: Bool
    let buckets: [Int]

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case name = "Name"
        case code = "Code"
        case weight = "Weight"
        case color = "Color"
        case userId = "UserId"
        case favorite = "Favorite"
        case buckets = "Buckets"
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(Int.self, forKey: .id)
        name = try container.decode(String.self, forKey: .name)
        code = try container.decode(String.self, forKey: .code)
        weight = try container.decodeFlexibleDouble(forKey: .weight) ?? 1
        color = try container.decode(String.self, forKey: .color)
        userId = try container.decode(Int.self, forKey: .userId)
        favorite = try container.decode(Bool.self, forKey: .favorite)
        buckets = try container.decodeIfPresent([Int].self, forKey: .buckets) ?? []
    }

    init(
        id: Int,
        name: String,
        code: String,
        weight: Double,
        color: String,
        userId: Int,
        favorite: Bool,
        buckets: [Int]
    ) {
        self.id = id
        self.name = name
        self.code = code
        self.weight = weight
        self.color = color
        self.userId = userId
        self.favorite = favorite
        self.buckets = buckets
    }
}

/// Which days one of a goal's ranges applies to (`goal_time_type`).
///
/// The three shapes the web's radio group offers are combinations of these:
/// one `allDays` range, a `weekdays` + `weekends` pair, or one range per named
/// day. Nothing enforces that server-side, but matching it keeps a goal
/// editable on either client.
nonisolated enum GoalTimeType: String, Codable, CaseIterable, Identifiable, Sendable {
    case allDays = "all_days"
    case monday
    case tuesday
    case wednesday
    case thursday
    case friday
    case saturday
    case sunday
    case weekdays
    case weekends

    var id: String {
        rawValue
    }

    /// The web's labels, so a goal reads the same on both clients.
    var label: String {
        switch self {
        case .allDays: "Goal"
        case .weekdays: "Weekday Goal"
        case .weekends: "Weekend Goal"
        case .monday: "Monday"
        case .tuesday: "Tuesday"
        case .wednesday: "Wednesday"
        case .thursday: "Thursday"
        case .friday: "Friday"
        case .saturday: "Saturday"
        case .sunday: "Sunday"
        }
    }

    /// The weekday/weekend group this type belongs to.
    ///
    /// Used to carry a goal's bounds across a shape change: going from a
    /// weekday/weekend pair to seven named days should give Saturday the
    /// *weekend* bound, not whichever range happened to be first.
    var group: GoalTimeType {
        switch self {
        case .saturday, .sunday, .weekends: .weekends
        case .monday, .tuesday, .wednesday, .thursday, .friday, .weekdays: .weekdays
        case .allDays: .allDays
        }
    }

    /// The seven named days, Monday first — the order the web lists them in.
    static let namedDays: [GoalTimeType] = [
        .monday, .tuesday, .wednesday, .thursday, .friday, .saturday, .sunday,
    ]
}

/// One min/max window of a goal, from `GET /api/goal/ranges/[id]`.
///
/// Mirrors `shared/types/service/GoalRange.ts`. `Encodable` as well, because
/// `goal/create` and `goal/edit` take the ranges back in this exact PascalCase
/// shape (the endpoints read `range.Minimum` / `range.TimeType`).
///
/// Both bounds are optional and both being nil is a real configuration: a goal
/// that only accumulates time. Values are whole seconds (`bigint` columns).
nonisolated struct GoalRange: Codable, Identifiable, Hashable, Sendable {
    /// Zero for a range the client just made up; the server ignores it and
    /// writes fresh rows on every save.
    let id: Int
    let timeGoalId: Int
    var minimum: Int?
    var maximum: Int?
    var timeType: GoalTimeType

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case timeGoalId = "TimeGoalId"
        case minimum = "Minimum"
        case maximum = "Maximum"
        case timeType = "TimeType"
    }

    init(id: Int = 0, timeGoalId: Int = 0, minimum: Int?, maximum: Int?, timeType: GoalTimeType) {
        self.id = id
        self.timeGoalId = timeGoalId
        self.minimum = minimum
        self.maximum = maximum
        self.timeType = timeType
    }
}

/// A one-off replacement for a goal's window on a single day, from
/// `GET /api/goaloverride/[id]`.
///
/// Mirrors `shared/types/service/GoalOverride.ts`. `date` is a bare
/// `yyyy-MM-dd` in the **account** timezone — the same day key the reporting
/// endpoints use — not a timestamp.
nonisolated struct GoalOverride: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    let timeGoalId: Int
    let date: String
    let minimum: Int?
    let maximum: Int?
    let reason: String

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case timeGoalId = "TimeGoalId"
        case date = "Date"
        case minimum = "Minimum"
        case maximum = "Maximum"
        case reason = "Reason"
    }
}

extension KeyedDecodingContainer {
    /// Decodes a number that may arrive as a JSON string.
    ///
    /// Postgres `decimal` columns serialize as strings through Drizzle, so
    /// `Goal.Weight` is `"1"` on `goal/all` but `1` on `goal/[id]`.
    func decodeFlexibleDouble(forKey key: Key) throws -> Double? {
        if let value = try? decodeIfPresent(Double.self, forKey: key) {
            return value
        }
        guard let text = try decodeIfPresent(String.self, forKey: key) else { return nil }
        return Double(text)
    }
}
