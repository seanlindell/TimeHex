//
//  GoalProgress.swift
//  TimeHex
//

import Foundation

/// Today's progress for one goal, from `GET /api/goal/progress`.
///
/// Mirrors `shared/types/view/GoalProgressView.ts`.
///
/// Unlike the day reports, this endpoint folds the **running flow** into each
/// goal's total as time still accruing, so a goal here can read ahead of the
/// same goal on `composite/day` for today until the flow is stopped.
nonisolated struct GoalProgress: Decodable, Identifiable, Hashable, Sendable {
    let goalId: Int
    let name: String
    let code: String
    let color: String
    /// Lower/upper bounds in seconds. Either may be null: a goal can be
    /// open-ended in one direction ("at least 2h", "at most 30m").
    let min: Double?
    let max: Double?
    let status: GoalStatusValue
    /// Seconds tracked toward this goal today.
    let duration: Double
    let formattedDuration: String
    /// Set when a one-off override replaced the goal's range for today.
    let overrideId: Int?
    let overrideReason: String?
    /// True when the goal was added or updated today.
    let goalAddedUpdated: Bool

    var id: Int {
        goalId
    }

    /// Hand-written so `GoalAddedUpdated` can default rather than being
    /// required: it shipped after the rest of the shape, and a build talking to
    /// an older server should still decode the goals it does understand.
    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        goalId = try container.decode(Int.self, forKey: .goalId)
        name = try container.decode(String.self, forKey: .name)
        code = try container.decode(String.self, forKey: .code)
        color = try container.decode(String.self, forKey: .color)
        min = try container.decodeIfPresent(Double.self, forKey: .min)
        max = try container.decodeIfPresent(Double.self, forKey: .max)
        status = try container.decode(GoalStatusValue.self, forKey: .status)
        duration = try container.decode(Double.self, forKey: .duration)
        formattedDuration = try container.decode(String.self, forKey: .formattedDuration)
        overrideId = try container.decodeIfPresent(Int.self, forKey: .overrideId)
        overrideReason = try container.decodeIfPresent(String.self, forKey: .overrideReason)
        goalAddedUpdated = try container.decodeIfPresent(Bool.self, forKey: .goalAddedUpdated) ?? false
    }

    init(
        goalId: Int,
        name: String,
        code: String,
        color: String,
        min: Double?,
        max: Double?,
        status: GoalStatusValue,
        duration: Double,
        formattedDuration: String,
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
        self.status = status
        self.duration = duration
        self.formattedDuration = formattedDuration
        self.overrideId = overrideId
        self.overrideReason = overrideReason
        self.goalAddedUpdated = goalAddedUpdated
    }

    enum CodingKeys: String, CodingKey {
        case goalId = "GoalId"
        case name = "Name"
        case code = "Code"
        case color = "Color"
        case min = "Min"
        case max = "Max"
        case status = "Status"
        case duration = "Duration"
        case formattedDuration = "FormattedDuration"
        case overrideId = "OverrideId"
        case overrideReason = "OverrideReason"
        case goalAddedUpdated = "GoalAddedUpdated"
    }

    /// Fraction of the way to the goal's minimum, clamped to 0...1.
    ///
    /// Nil when the goal has no minimum, since there is nothing to fill toward.
    var fractionOfMinimum: Double? {
        guard let min, min > 0 else { return nil }
        return Swift.min(Swift.max(duration / min, 0), 1)
    }

    var asteriskReason: String? {
        GoalAsterisk.reason(
            overrideId: overrideId,
            overrideReason: overrideReason,
            addedUpdated: goalAddedUpdated
        )
    }
}
