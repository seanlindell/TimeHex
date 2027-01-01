//
//  GoalRow.swift
//  TimeHex
//

import SwiftUI

/// One goal's standing: how far its bar has got, against its limits, and what
/// that means in words.
///
/// Shared by the Goals tab (today, from `goal/progress`) and the day screen (a
/// past day, from `composite/day`), which describe a goal with the same fields
/// under different names. So this takes the fields rather than either model,
/// and each gets a convenience initializer below.
struct GoalRow: View {
    let code: String
    let name: String
    let colorHex: String?
    let status: GoalStatusValue
    let duration: TimeInterval
    let minimum: Double?
    let maximum: Double?
    /// Why this day's limits differ from the goal's own. The web keeps it in a
    /// tooltip; a phone has nowhere to hover, so it is a line of its own.
    let asteriskReason: String?

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: typeSize.isAccessibilitySize ? 10 : 8) {
            if typeSize.isAccessibilitySize {
                accessibilityHeader
            } else {
                standardHeader
            }

            barAndAmount
            reason
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 6)
        .contentShape(.rect)
        .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(spoken))
    }

    private var standardHeader: some View {
        HStack(alignment: .center, spacing: 10) {
            ChipColumn(code: code, colorHex: colorHex)
            nameText
            Spacer(minLength: 6)
            stateLabel.fixedSize()
        }
    }

    private var accessibilityHeader: some View {
        VStack(alignment: .leading, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 8) {
                    BucketChip(code: code, colorHex: colorHex, size: .compact)
                    Spacer(minLength: 6)
                    stateLabel.fixedSize()
                }
                VStack(alignment: .leading, spacing: 6) {
                    BucketChip(code: code, colorHex: colorHex, size: .compact)
                    stateLabel
                }
            }
            nameText
        }
    }

    private var barAndAmount: some View {
        ViewThatFits(in: .horizontal) {
            if !typeSize.isAccessibilitySize {
                HStack(alignment: .center, spacing: 12) {
                    bar.frame(minWidth: 96)
                    amount.fixedSize()
                }
            }
            VStack(alignment: .leading, spacing: 6) {
                bar
                amount
            }
        }
    }

    private var nameText: some View {
        Text(name)
            .font(Theme.Typography.bodyStrong)
            .foregroundStyle(Theme.Colors.highlighted)
            .multilineTextAlignment(.leading)
    }

    private var stateLabel: some View {
        let state = GoalStanding(status: status, duration: duration, minimum: minimum, maximum: maximum)
        return HStack(spacing: 4) {
            Text(state.text)
            Image(systemName: status.symbolName)
                .imageScale(.small)
        }
        .font(Theme.Typography.footnoteStrong)
        .foregroundStyle(stateColor)
    }

    private var stateColor: Color {
        switch status {
        case .complete: Theme.Colors.primary
        case .over, .fail: Theme.Colors.error
        case .incomplete: Theme.Colors.muted
        }
    }

    private var bar: some View {
        let layout = GoalBarLayout(duration: duration, minimum: minimum, maximum: maximum)
        return UserColorBar(colorHex: colorHex, fraction: layout.fill, marks: layout.marks)
            .frame(height: 16)
    }

    private var amount: some View {
        let tracked = Text(GoalWidgetFormatting.compactTime(seconds: duration))
            .foregroundStyle(Theme.Colors.highlighted)
            .bold()
        return Text("\(tracked)\(GoalTarget.suffix(minimum: minimum, maximum: maximum))")
            .font(Theme.Typography.footnote.monospacedDigit())
            .foregroundStyle(Theme.Colors.muted)
    }

    @ViewBuilder
    private var reason: some View {
        if let asteriskReason {
            Label(asteriskReason, systemImage: "slider.horizontal.3")
                .font(Theme.Typography.caption)
                .foregroundStyle(Theme.Colors.muted)
                .multilineTextAlignment(.leading)
        }
    }

    private var spoken: String {
        var parts = [name, GoalWidgetFormatting.compactTime(seconds: duration) + GoalTarget.suffix(minimum: minimum, maximum: maximum)]
        parts.append(GoalStanding(status: status, duration: duration, minimum: minimum, maximum: maximum).text)
        switch status {
        case .fail: parts.append("missed")
        case .over: parts.append("over the maximum")
        case .incomplete: parts.append("in progress")
        case .complete: break
        }
        if let asteriskReason {
            parts.append(asteriskReason)
        }
        return parts.joined(separator: ", ")
    }
}

extension GoalRow {
    /// Today's progress, from `goal/progress`.
    init(goal: GoalProgress) {
        self.init(
            code: goal.code,
            name: goal.name,
            colorHex: goal.color,
            status: goal.status,
            duration: goal.duration,
            minimum: goal.min,
            maximum: goal.max,
            asteriskReason: goal.asteriskReason
        )
    }

    /// A specific day's outcome, from `composite/day`.
    init(goal: DayGoalStatus) {
        self.init(
            code: goal.code,
            name: goal.name,
            colorHex: goal.color,
            status: goal.status,
            duration: goal.duration,
            minimum: goal.min,
            maximum: goal.max,
            asteriskReason: goal.asteriskReason
        )
    }
}

/// A goal's standing in a few words, as the web puts it.
nonisolated struct GoalStanding {
    let text: String

    init(status: GoalStatusValue, duration: TimeInterval, minimum: Double?, maximum: Double?) {
        if status == .complete {
            text = "Met"
        } else if let maximum, duration > maximum {
            text = "\(GoalWidgetFormatting.compactDelta(seconds: duration - maximum)) over"
        } else if let minimum, minimum > 0 {
            text = "\(GoalWidgetFormatting.compactDelta(seconds: minimum - duration)) \(status == .fail ? "short" : "to go")"
        } else {
            text = "Open"
        }
    }
}

/// How a goal's bar is drawn. The track runs a little past a maximum, so a day
/// that goes over it shows by how much.
nonisolated struct GoalBarLayout: Equatable {
    /// 0...1 of the track.
    let fill: Double
    /// The minimum and the maximum, where they fall on the track.
    let marks: [Double]

    init(duration: TimeInterval, minimum: Double?, maximum: Double?) {
        let bound = maximum.map { $0 * 1.15 } ?? minimum ?? 0
        let scale = max(duration, bound, 1)
        fill = min(max(duration, 0) / scale, 1)
        var seen: [Double] = []
        for value in [minimum, maximum].compactMap(\.self) where value > 0 && value < scale && !seen.contains(value) {
            seen.append(value)
        }
        marks = seen.map { $0 / scale }
    }
}

/// Describes a goal's window in words, after the time tracked toward it. A
/// minimum of zero is none (a new goal starts with it); a maximum of zero is a cap.
nonisolated enum GoalTarget {
    static func suffix(minimum: Double?, maximum: Double?) -> String {
        switch (minimum.flatMap { $0 > 0 ? $0 : nil }, maximum) {
        case let (minimum?, maximum?) where minimum == maximum:
            " of exactly \(GoalWidgetFormatting.compactTime(seconds: minimum))"
        case let (minimum?, maximum?):
            " of \(GoalWidgetFormatting.compactTime(seconds: minimum)) to \(GoalWidgetFormatting.compactTime(seconds: maximum))"
        case let (minimum?, nil):
            " of \(GoalWidgetFormatting.compactTime(seconds: minimum))"
        case let (nil, maximum?):
            " of \(GoalWidgetFormatting.compactTime(seconds: maximum)) max"
        case (nil, nil):
            // A goal can leave a day without a target (weekends, say).
            ", no target"
        }
    }
}

#Preview("Goal rows") {
    List {
        GoalRow(goal: GoalProgress(
            goalId: 1, name: "Focus time", code: "FOCU", color: "#22c55e",
            min: 7200, max: nil, status: .incomplete,
            duration: 3600, formattedDuration: "1:00:00"
        ))
        GoalRow(goal: GoalProgress(
            goalId: 2, name: "Meetings cap", code: "MTG", color: "#3b82f6",
            min: nil, max: 3600, status: .over,
            duration: 5400, formattedDuration: "1:30:00",
            overrideId: 2, overrideReason: "Offsite"
        ))
        GoalRow(goal: GoalProgress(
            goalId: 3, name: "Reading", code: "READ", color: "#ffffff",
            min: 1800, max: 3600, status: .complete,
            duration: 2400, formattedDuration: "40:00",
            goalAddedUpdated: true
        ))
    }
}
