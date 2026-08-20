//
//  DayRecord.swift
//  TimeHex
//

import Foundation

/// One calendar day's cached goal summary, from
/// `GET /api/record/days?startDate=…&endDate=…` and `GET /api/record/[day]`.
///
/// Mirrors `shared/types/dayRecord.interface.ts`. Two things about this shape
/// are worth knowing before using it:
///
/// - **It carries no date.** `record/days` returns one element per day from
///   `startDate` to `endDate` inclusive, and the position in the array is the
///   only thing that says which day a record belongs to.
/// - **Its columns are nullable.** A cached row is rebuilt from stored goal
///   instances left-joined back to the goals, so a goal deleted since keeps its
///   duration but loses its name, code, and colour.
///
/// A day with `totalPercentage == nil` is one the server has nothing to say
/// about: a future date, a past one with no goals active, or one that falls
/// before the account's first entry — history it was never tracking for.
nonisolated struct DayRecord: Decodable, Hashable, Sendable {
    let totalPercentage: Double?
    let goalStatuses: [DayRecordGoal]

    /// A day the server had nothing for — also what the calendar shows for
    /// cells it hasn't loaded yet.
    static let empty = DayRecord(totalPercentage: nil, goalStatuses: [])

    /// Whether the day has a percentage to colour a calendar cell with.
    var hasData: Bool {
        totalPercentage != nil
    }
}

/// One goal's line in a `DayRecord`.
///
/// No `status` here, unlike `DayGoalStatus`: a cached row stores only the
/// duration and the bounds it was measured against, so met/missed is derived
/// rather than read. `isMet` does that derivation the same way the web's
/// calendar cell does.
///
/// Every field decodes leniently. A recalculated day returns a superset of this
/// shape (with `status`, `complete`, and a `weight` that is sometimes a string
/// and sometimes a number) while a cached one returns less, and the calendar
/// needs neither difference to draw a cell.
nonisolated struct DayRecordGoal: Decodable, Identifiable, Hashable, Sendable {
    let goalId: Int?
    let name: String?
    let code: String?
    let color: String?
    let min: Double?
    let max: Double?
    let duration: Double
    let overrideId: Int?
    let overrideReason: String?
    let goalAddedUpdated: Bool

    /// Falls back to the duration when the goal itself is gone, so several
    /// deleted goals in one day don't collide on a single id.
    var id: Int {
        goalId ?? -Int(duration.rounded())
    }

    /// A goal with neither bound counts as met, matching the web's
    /// `getGoalStatus` — there was nothing to miss.
    var isMet: Bool {
        if let min, duration < min {
            return false
        }
        if let max, duration > max {
            return false
        }
        return true
    }

    var asteriskReason: String? {
        GoalAsterisk.reason(
            overrideId: overrideId,
            overrideReason: overrideReason,
            addedUpdated: goalAddedUpdated
        )
    }

    enum CodingKeys: String, CodingKey {
        case goalId, name, code, color, min, max, duration
        case overrideId, overrideReason, goalAddedUpdated
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        goalId = try container.decodeIfPresent(Int.self, forKey: .goalId)
        name = try container.decodeIfPresent(String.self, forKey: .name)
        code = try container.decodeIfPresent(String.self, forKey: .code)
        color = try container.decodeIfPresent(String.self, forKey: .color)
        min = try container.decodeIfPresent(Double.self, forKey: .min)
        max = try container.decodeIfPresent(Double.self, forKey: .max)
        duration = try container.decodeIfPresent(Double.self, forKey: .duration) ?? 0
        overrideId = try container.decodeIfPresent(Int.self, forKey: .overrideId)
        overrideReason = try container.decodeIfPresent(String.self, forKey: .overrideReason)
        goalAddedUpdated = try container.decodeIfPresent(Bool.self, forKey: .goalAddedUpdated) ?? false
    }

    init(
        goalId: Int?,
        name: String?,
        code: String?,
        color: String?,
        min: Double?,
        max: Double?,
        duration: Double,
        overrideId: Int? = nil,
        overrideReason: String? = nil,
        goalAddedUpdated: Bool = false
    ) {
        self.goalId = goalId
        self.name = name
        self.code = code
        self.color = color
        self.min = min
        self.max = max
        self.duration = duration
        self.overrideId = overrideId
        self.overrideReason = overrideReason
        self.goalAddedUpdated = goalAddedUpdated
    }
}
