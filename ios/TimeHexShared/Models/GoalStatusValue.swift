//
//  GoalStatusValue.swift
//  TimeHex
//

import Foundation

/// Where a goal stands, as the server computes it.
///
/// Shared by `goal/progress` (today) and the day reports (`composite/day`,
/// `record/days`), which produce the same four strings from the same branch in
/// `PercentageService`. `.fail` only ever appears for a **finished** day: while
/// the day is still running an unmet goal stays `.incomplete`, because there is
/// still time left to meet it.
///
/// Decoded leniently — an unrecognized value maps to `.incomplete` rather than
/// failing the whole response, so adding a status server-side can't break
/// older builds. `Encodable` as well because it is re-serialized into the
/// widgets' App Group snapshot.
nonisolated enum GoalStatusValue: String, Codable, Sendable, CaseIterable {
    case incomplete
    case complete
    case over
    case fail

    init(from decoder: any Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = GoalStatusValue(rawValue: raw) ?? .incomplete
    }

    /// True when the goal was met. `.over` and `.fail` are both misses, in
    /// opposite directions.
    var isMet: Bool {
        self == .complete
    }

    /// SF Symbol the web's check / minus / cross icons map onto.
    var symbolName: String {
        switch self {
        case .complete: "checkmark"
        case .incomplete: "minus"
        case .over, .fail: "xmark"
        }
    }
}

/// Why a goal carries the `*` the web puts on its goal blocks and month
/// calendar (introduced for goal overrides, extended to added/updated goals).
///
/// One place for the precedence rule, since three different payloads
/// (`goal/progress`, `composite/day`, `record/days`) each carry the same two
/// fields and have to agree about which wins.
nonisolated enum GoalAsterisk {
    /// The tooltip text, or nil when the goal gets no asterisk. An active
    /// override takes precedence over "added or updated", matching the web.
    static func reason(overrideId: Int?, overrideReason: String?, addedUpdated: Bool) -> String? {
        if overrideId != nil {
            return overrideReason ?? "Goal override"
        }
        return addedUpdated ? "Goal added or updated this day" : nil
    }
}
