//
//  GoalWidgetFormatting.swift
//  TimeHex
//

import SwiftUI

/// Formatting, status wording, and layout capacity calculations for the Goal
/// Completion widget across all supported sizes.
///
/// Lives in `TimeHexShared` so both `TimeHexWidgets` and `TimeHexTests` share
/// the exact same wording and capacity rules.
nonisolated enum GoalWidgetFormatting {
    nonisolated enum StatusTone: Equatable, Sendable {
        case inProgress
        case met
        case over
        case missed
    }

    /// How a goal's current standing reads in the widget and to VoiceOver.
    nonisolated struct StatusSummary: Equatable, Sendable {
        /// Concise text drawn in the widget row (e.g. "40m left", "Met",
        /// "Met · 25m left", "At max", "10m over").
        let text: String
        /// Unambiguous phrasing for VoiceOver (distinguishes time left to reach
        /// a minimum from time remaining under a maximum).
        let spoken: String
        let tone: StatusTone
        /// SF Symbol paired with the status when a visual cue helps in monochrome
        /// / tinted rendering. Nil for plain in-progress states.
        let symbolName: String?
    }

    /// Formats a tracked or target duration the way the web's
    /// `formatHoursMinutes` does: seconds are dropped from a minute up, and
    /// shown below one minute so a 20s total doesn't read as "0m".
    static func compactTime(seconds: Double) -> String {
        let clamped = max(seconds, 0)
        let whole = Int(clamped)
        if whole > 0, whole < 60 {
            return "\(whole)s"
        }
        return DurationFormatter.compact(seconds: Double(whole))
    }

    /// Formats a strictly positive remaining, over, or short interval so a
    /// fractional-second gap never collapses to "0m left" or "0m over".
    static func compactDelta(seconds: Double) -> String {
        guard seconds > 0 else { return "0m" }
        if seconds < 60 {
            let rounded = max(1, Int(seconds.rounded(.up)))
            return rounded >= 60 ? "1m" : "\(rounded)s"
        }
        return DurationFormatter.compact(seconds: seconds)
    }

    /// Compact tracked duration for a goal, falling back to `formattedDuration`
    /// when reading a snapshot cached by a previous build.
    static func trackedText(for goal: TrackingSnapshot.Goal) -> String {
        if let duration = goal.duration {
            return compactTime(seconds: duration)
        }
        return goal.formattedDuration
    }

    /// Tracked time against the goal's active bounds for the Large widget
    /// (e.g. `"1h 20m / 2h"`, `"20m / 1h max"`, `"1h 35m / 1h–2h"`).
    static func trackedAgainstTargetText(for goal: TrackingSnapshot.Goal) -> String {
        let tracked = trackedText(for: goal)
        switch (goal.minimum, goal.maximum) {
        case let (minimum?, maximum?) where minimum == maximum:
            return "\(tracked) / \(compactTime(seconds: minimum))"
        case let (minimum?, maximum?):
            return "\(tracked) / \(compactTime(seconds: minimum))–\(compactTime(seconds: maximum))"
        case let (minimum?, nil):
            return "\(tracked) / \(compactTime(seconds: minimum))"
        case let (nil, maximum?):
            return "\(tracked) / \(compactTime(seconds: maximum)) max"
        case (nil, nil):
            return tracked
        }
    }

    /// VoiceOver phrasing of tracked time against the target.
    static func spokenTrackedAgainstTarget(for goal: TrackingSnapshot.Goal) -> String {
        let tracked = trackedText(for: goal)
        switch (goal.minimum, goal.maximum) {
        case let (minimum?, maximum?) where minimum == maximum:
            return "\(tracked) of \(compactTime(seconds: minimum))"
        case let (minimum?, maximum?):
            return "\(tracked) of \(compactTime(seconds: minimum)) to \(compactTime(seconds: maximum))"
        case let (minimum?, nil):
            return "\(tracked) of \(compactTime(seconds: minimum)) minimum"
        case let (nil, maximum?):
            return "\(tracked) of \(compactTime(seconds: maximum)) maximum"
        case (nil, nil):
            return tracked
        }
    }

    /// Status and time-left wording across minimum-only, maximum-only, bounded,
    /// unbounded, and legacy-cached goals.
    static func statusSummary(for goal: TrackingSnapshot.Goal) -> StatusSummary {
        switch goal.status {
        case .over: overStatusSummary(for: goal)
        case .fail: failStatusSummary(for: goal)
        case .incomplete: incompleteStatusSummary(for: goal)
        case .complete: completeStatusSummary(for: goal)
        }
    }

    /// Accessibility label for a compact Medium cell (shows code, name, tracked
    /// time, progress bar, and status indicator).
    static func mediumAccessibilityLabel(for goal: TrackingSnapshot.Goal) -> String {
        let summary = statusSummary(for: goal)
        return "\(goal.name), \(trackedText(for: goal)), \(summary.spoken)"
    }

    /// Accessibility label for a detailed Large row (shows full name, tracked
    /// against target, and status/time left).
    static func largeAccessibilityLabel(for goal: TrackingSnapshot.Goal) -> String {
        let summary = statusSummary(for: goal)
        return "\(goal.name), \(spokenTrackedAgainstTarget(for: goal)), \(summary.spoken)"
    }

    // MARK: - Status summary helpers

    private static func overStatusSummary(for goal: TrackingSnapshot.Goal) -> StatusSummary {
        if let duration = goal.duration, let maximum = goal.maximum, duration > maximum {
            let excess = compactDelta(seconds: duration - maximum)
            return StatusSummary(
                text: "\(excess) over",
                spoken: "\(excess) over maximum",
                tone: .over,
                symbolName: "xmark"
            )
        }
        return StatusSummary(
            text: "Over",
            spoken: "over maximum",
            tone: .over,
            symbolName: "xmark"
        )
    }

    private static func failStatusSummary(for goal: TrackingSnapshot.Goal) -> StatusSummary {
        if let duration = goal.duration, let minimum = goal.minimum, minimum > duration {
            let deficit = compactDelta(seconds: minimum - duration)
            return StatusSummary(
                text: "\(deficit) short",
                spoken: "\(deficit) short of minimum",
                tone: .missed,
                symbolName: "xmark"
            )
        }
        return StatusSummary(
            text: "Missed",
            spoken: "missed",
            tone: .missed,
            symbolName: "xmark"
        )
    }

    private static func incompleteStatusSummary(for goal: TrackingSnapshot.Goal) -> StatusSummary {
        if let duration = goal.duration, let minimum = goal.minimum, minimum > duration {
            let remaining = compactDelta(seconds: minimum - duration)
            return StatusSummary(
                text: "\(remaining) left",
                spoken: "\(remaining) left to reach minimum",
                tone: .inProgress,
                symbolName: nil
            )
        }
        return StatusSummary(
            text: "In progress",
            spoken: "in progress",
            tone: .inProgress,
            symbolName: nil
        )
    }

    private static func completeStatusSummary(for goal: TrackingSnapshot.Goal) -> StatusSummary {
        guard let duration = goal.duration, let maximum = goal.maximum else {
            return StatusSummary(text: "Met", spoken: "met", tone: .met, symbolName: "checkmark")
        }

        if maximum > duration {
            let headroom = compactDelta(seconds: maximum - duration)
            let text = goal.minimum != nil ? "Met · \(headroom) left" : "\(headroom) left"
            return StatusSummary(
                text: text,
                spoken: "met, \(headroom) left before maximum",
                tone: .met,
                symbolName: "checkmark"
            )
        }

        // At the exact maximum (duration == maximum).
        if let minimum = goal.minimum {
            if minimum == maximum {
                return StatusSummary(text: "Met", spoken: "met", tone: .met, symbolName: "checkmark")
            }
            return StatusSummary(
                text: "Met · at max",
                spoken: "met, at maximum",
                tone: .met,
                symbolName: "checkmark"
            )
        }

        return StatusSummary(
            text: "At max",
            spoken: "met, at maximum",
            tone: .met,
            symbolName: "checkmark"
        )
    }
}

/// Computes how many goals fit in the Medium and Large widgets for a given
/// usable size and Dynamic Type setting, so rows never clip and `"+N more"` is
/// always exact.
nonisolated enum GoalCompletionWidgetLayout {
    nonisolated struct Plan: Equatable, Sendable {
        let columns: Int
        let visibleCount: Int
        let overflowCount: Int
        /// True when `"+N more"` should be rendered as a bottom footer rather
        /// than inline in the header (Medium puts overflow in the header unless
        /// the stale badge occupies that slot; Large always uses a bottom footer).
        let usesBottomOverflowFooter: Bool
    }

    private static let textScales: [DynamicTypeSize: CGFloat] = [
        .xSmall: 0.85,
        .small: 0.9,
        .medium: 0.95,
        .large: 1.0,
        .xLarge: 1.08,
        .xxLarge: 1.18,
        .xxxLarge: 1.3,
        .accessibility1: 1.55,
        .accessibility2: 1.8,
        .accessibility3: 2.05,
        .accessibility4: 2.35,
        .accessibility5: 2.65,
    ]

    /// Approximate font scale factor for Dynamic Type sizes relative to `.large`.
    static func textScale(for size: DynamicTypeSize) -> CGFloat {
        textScales[size] ?? 1.0
    }

    /// Layout plan for `systemMedium`.
    ///
    /// Uses two columns at regular text sizes so 6–8 goals fit legibly, dropping
    /// to one column at accessibility text sizes or narrow widths. When not
    /// stale, `"+N more"` sits in the header trailing slot so overflow never
    /// steals a row of goals; when both stale and overflowing, `"+N more"` moves
    /// to a bottom footer and reserves its height cleanly.
    static func mediumPlan(
        goalCount: Int,
        availableSize: CGSize,
        dynamicTypeSize: DynamicTypeSize,
        isStale: Bool
    ) -> Plan {
        guard goalCount > 0 else {
            return Plan(columns: 2, visibleCount: 0, overflowCount: 0, usesBottomOverflowFooter: false)
        }

        let columns = (dynamicTypeSize.isAccessibilitySize || availableSize.width < 220) ? 1 : 2
        let scale = textScale(for: dynamicTypeSize)
        let headerHeight = max(24, ceil(24 * scale))
        let headerGap: CGFloat = 6
        let rowHeight = ceil(13 * scale) + 2 + 4
        let rowSpacing: CGFloat = 5
        let footerHeight = ceil(13 * scale) + 4

        let bodyHeight = max(0, availableSize.height - headerHeight - headerGap)
        let maxRowsNoFooter = max(1, Int(floor((bodyHeight + rowSpacing) / (rowHeight + rowSpacing))))
        let capacityNoFooter = min(maxRowsNoFooter, 4) * columns

        if goalCount <= capacityNoFooter {
            return Plan(
                columns: columns,
                visibleCount: goalCount,
                overflowCount: 0,
                usesBottomOverflowFooter: false
            )
        }

        // Overflowing: if not stale, "+N more" goes into the header trailing
        // slot, keeping all rows. If stale, the stale badge owns the header
        // trailing slot so "+N more" moves to a bottom footer.
        if !isStale {
            return Plan(
                columns: columns,
                visibleCount: capacityNoFooter,
                overflowCount: goalCount - capacityNoFooter,
                usesBottomOverflowFooter: false
            )
        }

        let bodyHeightWithFooter = max(0, bodyHeight - footerHeight)
        let maxRowsWithFooter = max(1, Int(floor((bodyHeightWithFooter + rowSpacing) / (rowHeight + rowSpacing))))
        let capacityWithFooter = min(maxRowsWithFooter, 4) * columns
        let visible = min(goalCount, capacityWithFooter)
        return Plan(
            columns: columns,
            visibleCount: visible,
            overflowCount: goalCount - visible,
            usesBottomOverflowFooter: goalCount > visible
        )
    }

    /// Layout plan for `systemLarge`.
    ///
    /// Always single-column so each goal gets its full name, progress bar,
    /// tracked/target reading, and time left. Always puts `"+N more"` in a
    /// bottom footer when goals overflow.
    static func largePlan(
        goalCount: Int,
        availableSize: CGSize,
        dynamicTypeSize: DynamicTypeSize
    ) -> Plan {
        guard goalCount > 0 else {
            return Plan(columns: 1, visibleCount: 0, overflowCount: 0, usesBottomOverflowFooter: false)
        }

        let scale = textScale(for: dynamicTypeSize)
        let headerHeight = max(36, ceil(36 * scale))
        let headerGap: CGFloat = 10
        // At accessibility sizes, each row stacks name / tracked / status / bar
        // so long names and numbers stay readable instead of colliding.
        let rowHeight: CGFloat = if dynamicTypeSize.isAccessibilitySize {
            ceil(16 * scale) + ceil(14 * scale) + ceil(14 * scale) + 12
        } else {
            ceil(16 * scale) + 3 + ceil(14 * scale) + 2
        }
        let rowSpacing: CGFloat = dynamicTypeSize.isAccessibilitySize ? 10 : 8
        let footerHeight = ceil(14 * scale) + 6

        let bodyHeight = max(0, availableSize.height - headerHeight - headerGap)
        let capacityNoFooter = max(1, Int(floor((bodyHeight + rowSpacing) / (rowHeight + rowSpacing))))

        if goalCount <= capacityNoFooter {
            return Plan(
                columns: 1,
                visibleCount: goalCount,
                overflowCount: 0,
                usesBottomOverflowFooter: false
            )
        }

        let bodyHeightWithFooter = max(0, bodyHeight - footerHeight)
        let capacityWithFooter = max(1, Int(floor((bodyHeightWithFooter + rowSpacing) / (rowHeight + rowSpacing))))
        let visible = min(goalCount, capacityWithFooter)
        return Plan(
            columns: 1,
            visibleCount: visible,
            overflowCount: goalCount - visible,
            usesBottomOverflowFooter: goalCount > visible
        )
    }
}
