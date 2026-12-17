//
//  GoalDraft.swift
//  TimeHex
//

import Foundation

/// How a goal's day coverage is arranged.
///
/// Three arrangements, matching the web's radio group: one window for every
/// day, a weekday/weekend pair, or one window per named day. Nothing enforces
/// this server-side — `goal_time_type` is just an enum on each range — but a
/// goal built out of these stays editable on either client, and `resolveGoalRange`
/// picks the day-specific range first, so mixing shapes would leave ranges that
/// never apply.
nonisolated enum GoalShape: String, CaseIterable, Identifiable, Sendable {
    case allDays
    case weekdayWeekend
    case perDay

    var id: String {
        rawValue
    }

    /// Phrased so the three read as distinct choices — "Every day" and "Each
    /// day", the obvious labels, are almost the same sentence.
    var label: String {
        switch self {
        case .allDays: "Same every day"
        case .weekdayWeekend: "Weekdays vs weekends"
        case .perDay: "Different each day"
        }
    }

    /// The ranges a goal of this shape has, in display order.
    var timeTypes: [GoalTimeType] {
        switch self {
        case .allDays: [.allDays]
        case .weekdayWeekend: [.weekdays, .weekends]
        case .perDay: GoalTimeType.namedDays
        }
    }

    /// Reads the shape back off a goal's stored ranges, the way the web does:
    /// from the first range's type alone.
    static func inferred(from ranges: [GoalRange]) -> GoalShape {
        switch ranges.first?.timeType {
        case .none, .allDays: .allDays
        case .weekdays, .weekends: .weekdayWeekend
        default: .perDay
        }
    }
}

/// The editable state of one goal, independent of any view.
///
/// A value type rather than fields on the form so the shape-switching and
/// validation rules — the parts with real behavior — can be tested without
/// standing up SwiftUI.
nonisolated struct GoalDraft: Hashable, Sendable {
    var name: String
    var code: String
    var colorHex: String
    /// Relative weight in the day's overall percentage; the web shows it as a
    /// percentage, where 1 is 100%.
    var weight: Double
    var favorite: Bool
    /// Bucket ids whose time counts toward the goal.
    var buckets: [Int]
    private(set) var originalCode: String?
    /// One window per `GoalTimeType` the shape covers.
    var ranges: [GoalRange]

    init(
        name: String = "",
        code: String = "",
        colorHex: String,
        weight: Double = 1,
        favorite: Bool = false,
        buckets: [Int] = [],
        ranges: [GoalRange]? = nil
    ) {
        self.name = name
        self.code = code
        self.colorHex = colorHex
        self.weight = weight
        self.favorite = favorite
        self.buckets = buckets
        // A brand-new goal starts as the web's default: one all-days window
        // with a zero minimum, which is the least surprising thing to edit.
        self.ranges = ranges ?? [GoalRange(minimum: 0, maximum: nil, timeType: .allDays)]
    }

    /// Loads an existing goal. Ranges arrive from `goal/ranges/[id]`; a goal
    /// with none (possible, though the web never writes one) falls back to the
    /// same default a new goal gets.
    init(goal: EditGoal, ranges: [GoalRange]) {
        self.init(
            name: goal.name,
            code: goal.code,
            colorHex: goal.color,
            weight: goal.weight,
            favorite: goal.favorite,
            buckets: goal.buckets,
            ranges: ranges.isEmpty ? nil : ranges
        )
        originalCode = goal.code
    }

    var shape: GoalShape {
        GoalShape.inferred(from: ranges)
    }

    /// Rebuilds the ranges for a different shape.
    ///
    /// Bounds carry over rather than resetting — switching "same every day" to
    /// "different each day" should give seven copies of what was there, not
    /// seven empty windows. The web resets them to a zero minimum instead,
    /// which throws the user's numbers away.
    ///
    /// Each new range looks for its bounds in three places, in order: a range
    /// of exactly that type, a range covering the same **day group**, and
    /// finally whatever came first. The middle step is what keeps a
    /// weekday/weekend pair intact in both directions — without it, expanding
    /// to named days would hand Saturday the weekday bound, silently rewriting
    /// the weekend half of the goal.
    mutating func apply(shape: GoalShape) {
        guard shape != self.shape else { return }

        let byType = Dictionary(ranges.map { ($0.timeType, $0) }, uniquingKeysWith: { first, _ in first })
        let byGroup = Dictionary(ranges.map { ($0.timeType.group, $0) }, uniquingKeysWith: { first, _ in first })
        let template = ranges.first

        ranges = shape.timeTypes.map { timeType in
            let source = byType[timeType] ?? byGroup[timeType.group] ?? template
            return GoalRange(minimum: source?.minimum, maximum: source?.maximum, timeType: timeType)
        }
    }

    // MARK: - Validation

    var trimmedName: String {
        name.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var trimmedCode: String {
        code.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// What the server requires: a name, a valid code, a positive weight, at
    /// least one bucket — without buckets a goal can never accumulate anything
    /// — and no range whose minimum is above its maximum.
    var isValid: Bool {
        !trimmedName.isEmpty && trimmedName.unicodeScalars.count <= 255
            && CodeRules.isValid(trimmedCode, original: originalCode)
            && weight > 0
            && !buckets.isEmpty
            && !ranges.isEmpty
            && impossibleRanges.isEmpty
    }

    /// Ranges whose minimum is above their maximum. The server rejects these,
    /// so the footer names the offending day rather than letting the save fail
    /// with a message that doesn't say which one it was.
    var impossibleRanges: [GoalRange] {
        ranges.filter { range in
            guard let minimum = range.minimum, let maximum = range.maximum else { return false }
            return minimum > maximum
        }
    }

    /// The body `goal/create` and `goal/edit` take.
    var input: GoalInput {
        GoalInput(
            name: trimmedName,
            code: trimmedCode,
            color: colorHex,
            weight: weight,
            favorite: favorite,
            buckets: buckets,
            goalRanges: ranges
        )
    }
}
