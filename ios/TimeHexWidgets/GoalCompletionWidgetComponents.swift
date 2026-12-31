//
//  GoalCompletionWidgetComponents.swift
//  TimeHexWidgets
//

import SwiftUI
import WidgetKit

/// The app's score: the hexagon's outline fills clockwise, in the score's color.
/// Its track adapts for tinted Home Screens.
struct CompletionHexagon: View {
    let percentage: Double?
    let lineWidth: CGFloat
    let isAccented: Bool

    var body: some View {
        ZStack {
            Hexagon()
                .stroke(
                    isAccented ? Color.primary.opacity(0.22) : Theme.Colors.inset,
                    style: StrokeStyle(lineWidth: lineWidth, lineJoin: .round)
                )
            if let percentage, percentage > 0 {
                Hexagon()
                    .trim(from: 0, to: min(percentage / 100, 1))
                    .stroke(
                        CompletionGradient.color(for: percentage),
                        style: StrokeStyle(lineWidth: lineWidth, lineCap: .round, lineJoin: .round)
                    )
                    .widgetAccentable()
            }
        }
        .aspectRatio(100 / 106, contentMode: .fit)
    }
}

/// Compact cell for the two-column Medium grid: code, name, status cue,
/// compact tracked duration, and a full-width progress bar.
struct MediumGoalCell: View {
    let goal: TrackingSnapshot.Goal
    let isAccented: Bool

    var body: some View {
        let summary = GoalWidgetFormatting.statusSummary(for: goal)

        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
                Text(goal.code)
                    .font(Theme.Typography.manrope(11, .heavy, relativeTo: .caption2))
                    .foregroundStyle(Color.ink(goal.colorHex))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .layoutPriority(1)
                    .widgetAccentable()

                Text(goal.name)
                    .font(Theme.Typography.manrope(11, relativeTo: .caption2))
                    .foregroundStyle(Theme.Colors.highlighted)
                    .lineLimit(1)
                    .truncationMode(.tail)

                Spacer(minLength: 2)

                if let symbolName = summary.symbolName {
                    Image(systemName: symbolName)
                        .font(.system(size: 8, weight: .bold))
                        .foregroundStyle(goalStatusColor(for: summary.tone))
                        .widgetAccentable()
                }

                Text(GoalWidgetFormatting.trackedText(for: goal))
                    .font(Theme.Typography.manrope(11, relativeTo: .caption2).monospacedDigit())
                    .foregroundStyle(summary.tone == .over ? Theme.Colors.error : Theme.Colors.muted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .layoutPriority(2)
            }

            GoalProgressBar(goal: goal, height: 4, isAccented: isAccented)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(GoalWidgetFormatting.mediumAccessibilityLabel(for: goal)))
    }
}

/// Detailed row for the Large widget: full goal name, status / time left,
/// progress bar (with minimum mark on bounded goals), and tracked/target time.
struct LargeGoalRow: View {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    let goal: TrackingSnapshot.Goal
    let isAccented: Bool

    var body: some View {
        let summary = GoalWidgetFormatting.statusSummary(for: goal)

        Group {
            if dynamicTypeSize.isAccessibilitySize {
                accessibilityLayout(summary: summary)
            } else {
                standardLayout(summary: summary)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(GoalWidgetFormatting.largeAccessibilityLabel(for: goal)))
    }

    private func standardLayout(summary: GoalWidgetFormatting.StatusSummary) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                BucketDot(colorHex: goal.colorHex, size: 7)
                    .widgetAccentable()

                Text(goal.name)
                    .font(Theme.Typography.footnoteStrong)
                    .foregroundStyle(Theme.Colors.highlighted)
                    .lineLimit(1)
                    .truncationMode(.tail)

                Spacer(minLength: 4)

                GoalStatusBadge(summary: summary)
                    .layoutPriority(1)
            }

            HStack(spacing: 8) {
                GoalProgressBar(goal: goal, height: 5, isAccented: isAccented)

                Text(GoalWidgetFormatting.trackedAgainstTargetText(for: goal))
                    .font(Theme.Typography.caption.monospacedDigit())
                    .foregroundStyle(Theme.Colors.muted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
                    .layoutPriority(1)
            }
        }
    }

    private func accessibilityLayout(summary: GoalWidgetFormatting.StatusSummary) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                BucketDot(colorHex: goal.colorHex, size: 7)
                    .widgetAccentable()

                Text(goal.name)
                    .font(Theme.Typography.footnoteStrong)
                    .foregroundStyle(Theme.Colors.highlighted)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }

            Text(GoalWidgetFormatting.trackedAgainstTargetText(for: goal))
                .font(Theme.Typography.caption.monospacedDigit())
                .foregroundStyle(Theme.Colors.muted)
                .lineLimit(1)

            GoalStatusBadge(summary: summary)

            GoalProgressBar(goal: goal, height: 5, isAccented: isAccented)
        }
    }
}

/// Status and time-left reading for a Large widget row, pairing a symbol with
/// text so met and over states remain distinguishable on tinted Home Screens.
struct GoalStatusBadge: View {
    let summary: GoalWidgetFormatting.StatusSummary

    var body: some View {
        HStack(spacing: 3) {
            if let symbolName = summary.symbolName {
                Image(systemName: symbolName)
                    .font(.caption2.weight(.bold))
            }
            Text(summary.text)
                .font(Theme.Typography.caption)
                .monospacedDigit()
        }
        .foregroundStyle(goalStatusColor(for: summary.tone))
        .lineLimit(1)
        .minimumScaleFactor(0.85)
        .widgetAccentable(summary.tone != .inProgress)
    }
}

/// Horizontal progress bar for a goal, with an optional minimum tick mark when
/// a goal has both a minimum and a larger maximum.
struct GoalProgressBar: View {
    let goal: TrackingSnapshot.Goal
    let height: CGFloat
    let isAccented: Bool

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            let fillWidth = max(0, width * goal.barFraction)
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(isAccented ? Color.primary.opacity(0.22) : Theme.Colors.inset)

                if isAccented, let mark = goal.minimumMarkFraction, goal.barFraction >= mark {
                    // On tinted Home Screens both the fill and a tick render in
                    // monochrome; split the fill with a crisp 2pt notch at the
                    // minimum mark so the bound stays visible after it is passed.
                    let markX = max(1, min(width - 1, width * mark))
                    let leftWidth = max(0, markX - 1)
                    let rightStart = min(fillWidth, markX + 1)
                    let rightWidth = max(0, fillWidth - rightStart)
                    ZStack(alignment: .leading) {
                        Rectangle()
                            .fill(tint)
                            .frame(width: leftWidth)
                        if rightWidth > 0 {
                            Rectangle()
                                .fill(tint)
                                .frame(width: rightWidth)
                                .offset(x: rightStart)
                        }
                    }
                    .frame(width: fillWidth, alignment: .leading)
                    .clipShape(Capsule())
                    .widgetAccentable()
                } else {
                    Capsule()
                        .fill(tint)
                        .overlay(Capsule().strokeBorder(Theme.Colors.muted.opacity(isAccented ? 0 : 0.4), lineWidth: 0.5))
                        .frame(width: fillWidth)
                        .widgetAccentable()
                }
            }
            .frame(height: height)
            .overlay(alignment: .leading) {
                if let mark = goal.minimumMarkFraction, !(isAccented && goal.barFraction >= mark) {
                    RoundedRectangle(cornerRadius: 0.75)
                        .fill(isAccented ? Color.primary.opacity(0.8) : Theme.Colors.highlighted.opacity(0.65))
                        .frame(width: 1.5, height: height + 3)
                        .offset(x: max(0, min(width - 1.5, width * mark - 0.75)))
                }
            }
        }
        .frame(height: height)
    }

    private var tint: Color {
        Color.bucket(goal.colorHex)
    }
}

private func goalStatusColor(for tone: GoalWidgetFormatting.StatusTone) -> Color {
    switch tone {
    case .met: Theme.Colors.primary
    case .over, .missed: Theme.Colors.error
    case .inProgress: Theme.Colors.muted
    }
}
