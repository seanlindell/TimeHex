//
//  GoalStatusCard.swift
//  TimeHex
//

import SwiftUI

/// One goal's standing, as a ring with its code inside.
///
/// Shared by the Goals tab (today, from `goal/progress`) and the day detail
/// screen (a past day, from `composite/day`), which describe a goal with the
/// same fields under different names — so this takes the fields rather than
/// either model, and each gets a convenience initializer below.
///
/// The web's asterisk convention is carried over, but not its tooltip: iOS has
/// nowhere to hover, so the reason is rendered underneath instead of hidden
/// behind the `*`. The `*` itself is kept so the two clients look alike at a
/// glance.
struct GoalStatusCard: View {
    let code: String
    let name: String
    let colorHex: String?
    let status: GoalStatusValue
    let formattedDuration: String
    /// Progress toward the goal's minimum, 0...1. Nil for a goal with no
    /// minimum, which draws a full ring — there is nothing left to fill.
    let progress: Double?
    let minimum: Double?
    let maximum: Double?
    let asteriskReason: String?

    var body: some View {
        VStack(spacing: 8) {
            ZStack {
                ProgressRing(
                    progress: progress ?? 1,
                    status: status,
                    colorHex: colorHex,
                    lineWidth: 8
                )

                VStack(spacing: 2) {
                    Text(code)
                        .font(Theme.Typography.code)
                        .foregroundStyle(Color.bucket(colorHex))
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)

                    Image(systemName: status.symbolName)
                        .font(.caption.weight(.bold))
                        .foregroundStyle(statusColor)
                }
                .padding(20)
            }
            .frame(width: 96, height: 96)

            Text(name)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.Colors.label)
                .multilineTextAlignment(.center)
                .lineLimit(2)

            Text(formattedDuration)
                .font(Theme.Typography.duration)
                .foregroundStyle(Theme.Colors.secondaryLabel)

            if let target = GoalTarget.text(minimum: minimum, maximum: maximum) {
                Text(target)
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.tertiaryLabel)
                    .multilineTextAlignment(.center)
            }

            if let asteriskReason {
                Text("* \(asteriskReason)")
                    .font(.caption2)
                    .foregroundStyle(Theme.Colors.tertiaryLabel)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 12)
        .padding(.horizontal, 8)
        .background(Theme.Colors.elevated, in: RoundedRectangle(cornerRadius: Theme.Metrics.cornerRadius))
        .overlay(
            RoundedRectangle(cornerRadius: Theme.Metrics.cornerRadius)
                .strokeBorder(Color.bucket(colorHex).opacity(0.35), lineWidth: 2)
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(accessibilityLabel))
    }

    private var statusColor: Color {
        switch status {
        case .complete: Theme.Colors.success
        case .over: Theme.Colors.over
        case .fail: Theme.Colors.danger
        case .incomplete: Theme.Colors.tertiaryLabel
        }
    }

    private var accessibilityLabel: String {
        var parts = [name, formattedDuration, statusPhrase]
        if let target = GoalTarget.text(minimum: minimum, maximum: maximum) {
            parts.append(target)
        }
        if let asteriskReason {
            parts.append(asteriskReason)
        }
        return parts.joined(separator: ", ")
    }

    private var statusPhrase: String {
        switch status {
        case .complete: "met"
        case .over: "over the maximum"
        case .fail: "missed"
        case .incomplete: "in progress"
        }
    }
}

extension GoalStatusCard {
    /// Today's progress, from `goal/progress`.
    init(goal: GoalProgress) {
        self.init(
            code: goal.code,
            name: goal.name,
            colorHex: goal.color,
            status: goal.status,
            formattedDuration: goal.formattedDuration,
            progress: goal.fractionOfMinimum,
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
            formattedDuration: goal.formattedDuration,
            progress: goal.fractionOfMinimum,
            minimum: goal.min,
            maximum: goal.max,
            asteriskReason: goal.asteriskReason
        )
    }
}

/// Describes a goal's window in words.
///
/// A goal can bound one end, both, or neither — "neither" is a real
/// configuration (a goal that only tracks time), and it has no target line
/// rather than an empty one.
nonisolated enum GoalTarget {
    static func text(minimum: Double?, maximum: Double?) -> String? {
        switch (minimum, maximum) {
        case let (minimum?, maximum?):
            "\(DurationFormatter.compact(seconds: minimum)) – \(DurationFormatter.compact(seconds: maximum))"
        case let (minimum?, nil):
            "at least \(DurationFormatter.compact(seconds: minimum))"
        case let (nil, maximum?):
            "at most \(DurationFormatter.compact(seconds: maximum))"
        case (nil, nil):
            nil
        }
    }
}

#Preview("Goal cards") {
    ScrollView {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
            GoalStatusCard(goal: GoalProgress(
                goalId: 1, name: "Focus time", code: "FOCUS", color: "#22c55e",
                min: 7200, max: nil, status: .incomplete,
                duration: 3600, formattedDuration: "1:00:00"
            ))
            GoalStatusCard(goal: GoalProgress(
                goalId: 2, name: "Meetings cap", code: "MTG", color: "#3b82f6",
                min: nil, max: 3600, status: .over,
                duration: 5400, formattedDuration: "1:30:00",
                overrideId: 2, overrideReason: "Offsite"
            ))
            GoalStatusCard(goal: GoalProgress(
                goalId: 3, name: "Reading", code: "READ", color: "#f59e0b",
                min: 1800, max: 3600, status: .complete,
                duration: 2400, formattedDuration: "40:00",
                goalAddedUpdated: true
            ))
        }
        .padding()
    }
}
