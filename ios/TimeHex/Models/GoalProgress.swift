//
//  GoalProgress.swift
//  TimeHex
//

import Foundation

/// Today's progress for one goal, from `GET /api/goal/progress`.
///
/// Mirrors `shared/types/view/GoalProgressView.ts`.
nonisolated struct GoalProgress: Decodable, Identifiable, Hashable, Sendable {
    let goalId: Int
    let name: String
    let code: String
    let color: String
    /// Lower/upper bounds in seconds. Either may be null: a goal can be
    /// open-ended in one direction ("at least 2h", "at most 30m").
    let min: Double?
    let max: Double?
    let status: Status
    /// Seconds tracked toward this goal today.
    let duration: Double
    let formattedDuration: String
    /// Set when a one-off override replaced the goal's range for today.
    let overrideId: Int?
    let overrideReason: String?

    var id: Int {
        goalId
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
    }

    /// Server-computed state. Decoded leniently: an unrecognized value maps to
    /// `.incomplete` rather than failing the whole response, so adding a status
    /// server-side can't break older builds.
    enum Status: String, Decodable, Sendable {
        case incomplete
        case complete
        case over

        init(from decoder: any Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Status(rawValue: raw) ?? .incomplete
        }
    }

    /// Fraction of the way to the goal's minimum, clamped to 0...1.
    ///
    /// Nil when the goal has no minimum, since there is nothing to fill toward.
    var fractionOfMinimum: Double? {
        guard let min, min > 0 else { return nil }
        return Swift.min(Swift.max(duration / min, 0), 1)
    }
}
