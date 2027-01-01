//
//  GoalCompletionWidget.swift
//  TimeHexWidgets
//

import SwiftUI
import WidgetKit

/// Today's goal completion at a glance — the number the web dashboard leads
/// with, on the Home Screen.
struct GoalCompletionWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "net.timehex.widget.goalCompletion", provider: TrackingTimelineProvider()) { entry in
            GoalCompletionWidgetView(entry: entry)
                .containerBackground(Theme.Colors.shell, for: .widget)
        }
        .configurationDisplayName("Goal Completion")
        .description("Today's overall goal completion, and where each goal stands.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct GoalCompletionWidgetView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var renderingMode
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    let entry: TrackingEntry

    var body: some View {
        if entry.isSignedOut {
            WidgetSignedOutView()
        } else {
            switch family {
            case .systemSmall:
                small
            case .systemLarge:
                large
                    .dynamicTypeSize(...GoalCompletionWidgetLayout.maxLargeDynamicTypeSize)
            default:
                medium
                    .dynamicTypeSize(...GoalCompletionWidgetLayout.maxMediumDynamicTypeSize)
            }
        }
    }

    // MARK: - Small

    private var small: some View {
        VStack(spacing: 8) {
            smallCompletionScore
            if entry.isFromCache {
                StaleBadge(capturedAt: entry.snapshot.cacheDate(for: .goals), alignment: .center)
            } else {
                Text(entry.snapshot.goals.isEmpty ? "No goals today" : "\(metGoals) of \(entry.snapshot.goals.count) goals met")
                    .font(Theme.Typography.manrope(11, relativeTo: .caption2))
                    .foregroundStyle(Theme.Colors.muted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // MARK: - Medium

    private var medium: some View {
        GeometryReader { proxy in
            let goals = entry.snapshot.goals
            let plan = GoalCompletionWidgetLayout.mediumPlan(
                goalCount: goals.count,
                availableSize: proxy.size,
                dynamicTypeSize: dynamicTypeSize,
                isStale: entry.isFromCache
            )

            VStack(alignment: .leading, spacing: 0) {
                mediumHeader(overflowCount: plan.usesBottomOverflowFooter ? 0 : plan.overflowCount)
                    .padding(.bottom, 6)

                if goals.isEmpty {
                    emptyState(showIcon: false)
                } else {
                    LazyVGrid(
                        columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: plan.columns),
                        spacing: 4
                    ) {
                        ForEach(goals.prefix(plan.visibleCount)) { goal in
                            MediumGoalCell(goal: goal, isAccented: isAccented)
                        }
                    }

                    Spacer(minLength: 0)

                    if plan.usesBottomOverflowFooter, plan.overflowCount > 0 {
                        overflowText(plan.overflowCount, font: Theme.Typography.manrope(11, relativeTo: .caption2))
                            .frame(maxWidth: .infinity, alignment: .trailing)
                            .padding(.top, 4)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    private func mediumHeader(overflowCount: Int) -> some View {
        let goals = entry.snapshot.goals
        return HStack(spacing: 8) {
            HStack(spacing: 8) {
                CompletionHexagon(
                    percentage: entry.snapshot.displayPercentage,
                    lineWidth: 3.5,
                    isAccented: isAccented
                )
                .frame(width: 24, height: 24)

                Text(percentageText)
                    .font(Theme.Typography.manrope(17, .heavy, relativeTo: .headline))
                    .monospacedDigit()
                    .foregroundStyle(Theme.Colors.highlighted)
                    .lineLimit(1)
                    .layoutPriority(2)

                if !dynamicTypeSize.isAccessibilitySize {
                    Text(goals.isEmpty ? "No goals today" : "\(metGoals) of \(goals.count) met")
                        .font(Theme.Typography.caption)
                        .foregroundStyle(Theme.Colors.muted)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                        .layoutPriority(1)
                }
            }
            .layoutPriority(1)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(headerAccessibilityLabel))

            Spacer(minLength: 4)

            if entry.isFromCache, overflowCount > 0 {
                // Extreme accessibility size where bottom footer could not fit
                // alongside a row: keep both indicators compact in the header.
                VStack(alignment: .trailing, spacing: 1) {
                    StaleBadge(capturedAt: entry.snapshot.cacheDate(for: .goals), alignment: .trailing)
                    overflowText(overflowCount, font: Theme.Typography.manrope(11, relativeTo: .caption2))
                }
            } else if entry.isFromCache {
                StaleBadge(capturedAt: entry.snapshot.cacheDate(for: .goals), alignment: .trailing)
            } else if overflowCount > 0 {
                overflowText(overflowCount, font: Theme.Typography.manrope(11, relativeTo: .caption2))
                    .layoutPriority(1)
            }
        }
    }

    // MARK: - Large

    private var large: some View {
        GeometryReader { proxy in
            let goals = entry.snapshot.goals
            let plan = GoalCompletionWidgetLayout.largePlan(
                goalCount: goals.count,
                availableSize: proxy.size,
                dynamicTypeSize: dynamicTypeSize
            )
            let rowSpacing: CGFloat = dynamicTypeSize.isAccessibilitySize ? 10 : 5

            VStack(alignment: .leading, spacing: 0) {
                largeHeader
                    .padding(.bottom, 5)

                Divider()
                    .opacity(isAccented ? 0.35 : 1)
                    .padding(.bottom, 5)

                if goals.isEmpty {
                    emptyState(showIcon: true)
                } else {
                    VStack(alignment: .leading, spacing: rowSpacing) {
                        ForEach(goals.prefix(plan.visibleCount)) { goal in
                            LargeGoalRow(goal: goal, isAccented: isAccented)
                        }
                    }

                    Spacer(minLength: 0)

                    if plan.overflowCount > 0 {
                        overflowText(plan.overflowCount, font: Theme.Typography.caption)
                            .frame(maxWidth: .infinity, alignment: .trailing)
                            .padding(.top, 4)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    private var largeHeader: some View {
        let goals = entry.snapshot.goals
        return HStack(spacing: 10) {
            HStack(spacing: 10) {
                CompletionHexagon(
                    percentage: entry.snapshot.displayPercentage,
                    lineWidth: 4.5,
                    isAccented: isAccented
                )
                .frame(width: 34, height: 34)

                VStack(alignment: .leading, spacing: 1) {
                    Text(percentageText)
                        .font(Theme.Typography.manrope(20, .heavy, relativeTo: .title3))
                        .monospacedDigit()
                        .foregroundStyle(Theme.Colors.highlighted)
                        .lineLimit(1)

                    Text(goals.isEmpty ? "No goals today" : "\(metGoals) of \(goals.count) goals met")
                        .font(Theme.Typography.caption)
                        .foregroundStyle(Theme.Colors.muted)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
            }
            .layoutPriority(1)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(headerAccessibilityLabel))

            Spacer(minLength: 4)

            if entry.isFromCache {
                StaleBadge(capturedAt: entry.snapshot.cacheDate(for: .goals), alignment: .trailing)
            }
        }
    }

    // MARK: - Shared pieces

    private var isAccented: Bool {
        renderingMode == .accented
    }

    private var percentageText: String {
        entry.snapshot.displayPercentage.map(ScoreText.short) ?? "—"
    }

    private var headerAccessibilityLabel: String {
        let goals = entry.snapshot.goals
        let pct = entry.snapshot.displayPercentage.map(ScoreText.spoken) ?? "unavailable"
        let count = goals.isEmpty ? "no goals today" : "\(metGoals) of \(goals.count) goals met"
        return "Goal completion, \(pct), \(count)"
    }

    /// Large headline score for the small widget.
    private var smallCompletionScore: some View {
        let percentage = entry.snapshot.displayPercentage

        return ZStack {
            CompletionHexagon(
                percentage: percentage,
                lineWidth: 9,
                isAccented: isAccented
            )

            Text(percentageText)
                .font(Theme.Typography.manrope(24, .heavy, relativeTo: .title2))
                .foregroundStyle(Theme.Colors.highlighted)
                .minimumScaleFactor(0.5)
                .lineLimit(1)
                .padding(16)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Goal completion"))
        .accessibilityValue(Text(percentage.map(ScoreText.spoken) ?? "Unavailable"))
    }

    private func emptyState(showIcon: Bool) -> some View {
        VStack(spacing: 6) {
            if showIcon {
                Image(systemName: "target")
                    .font(.title2)
                    .foregroundStyle(Theme.Colors.muted)
            }
            Text("No goals are active today.")
                .font(Theme.Typography.caption)
                .foregroundStyle(Theme.Colors.muted)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func overflowText(_ count: Int, font: Font) -> some View {
        Text("+\(count) more")
            .font(font)
            .foregroundStyle(Theme.Colors.muted)
            .lineLimit(1)
            .minimumScaleFactor(0.75)
            .accessibilityLabel(Text("\(count) more \(count == 1 ? "goal" : "goals")"))
    }

    private var metGoals: Int {
        entry.snapshot.goals.filter(\.status.isMet).count
    }
}

#Preview("Small", as: .systemSmall) {
    GoalCompletionWidget()
} timeline: {
    TrackingEntry.placeholder()
}

#Preview("Medium", as: .systemMedium) {
    GoalCompletionWidget()
} timeline: {
    TrackingEntry.placeholder()
}

#Preview("Large", as: .systemLarge) {
    GoalCompletionWidget()
} timeline: {
    TrackingEntry.placeholder()
}

#Preview("Large — Stale", as: .systemLarge) {
    GoalCompletionWidget()
} timeline: {
    TrackingEntry(
        date: Date(),
        snapshot: .preview,
        isSignedOut: false,
        isFromCache: true
    )
}

#Preview("Medium — Empty", as: .systemMedium) {
    GoalCompletionWidget()
} timeline: {
    TrackingEntry(
        date: Date(),
        snapshot: .empty,
        isSignedOut: false,
        isFromCache: false
    )
}

#Preview("Large — Signed Out", as: .systemLarge) {
    GoalCompletionWidget()
} timeline: {
    TrackingEntry(
        date: Date(),
        snapshot: .empty,
        isSignedOut: true,
        isFromCache: false
    )
}
