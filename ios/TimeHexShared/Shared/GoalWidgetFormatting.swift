//
//  GoalWidgetFormatting.swift
//  TimeHex
//

import SwiftUI

/// Formatting and status wording for the Goal Completion widget across all
/// supported sizes.
///
/// Lives in `TimeHexShared` so both `TimeHexWidgets` and `TimeHexTests` share
/// the exact same wording rules.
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
    ///
    /// Treats a non-positive minimum as no minimum, matching `GoalDraft`'s
    /// default (`minimum: 0`) and the web's `goalTarget`. A zero maximum is a
    /// real cap and stays visible.
    static func trackedAgainstTargetText(for goal: TrackingSnapshot.Goal) -> String {
        let tracked = trackedText(for: goal)
        switch (effectiveMinimum(for: goal), goal.maximum) {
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
        switch (effectiveMinimum(for: goal), goal.maximum) {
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

    private static func effectiveMinimum(for goal: TrackingSnapshot.Goal) -> Double? {
        guard let minimum = goal.minimum, minimum > 0 else { return nil }
        return minimum
    }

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
        if let duration = goal.duration, let minimum = effectiveMinimum(for: goal), minimum > duration {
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
        if let duration = goal.duration, let minimum = effectiveMinimum(for: goal), minimum > duration {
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

        let minimum = effectiveMinimum(for: goal)

        if maximum > duration {
            let headroom = compactDelta(seconds: maximum - duration)
            let text = minimum != nil ? "Met · \(headroom) left" : "\(headroom) left"
            return StatusSummary(
                text: text,
                spoken: "met, \(headroom) left before maximum",
                tone: .met,
                symbolName: "checkmark"
            )
        }

        // At the exact maximum (duration == maximum).
        if let minimum {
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
