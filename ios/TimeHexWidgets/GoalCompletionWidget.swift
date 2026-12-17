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
                .containerBackground(Theme.Colors.background, for: .widget)
        }
        .configurationDisplayName("Goal Completion")
        .description("Today's overall goal completion, and where each goal stands.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct GoalCompletionWidgetView: View {
    @Environment(\.widgetFamily) private var family

    let entry: TrackingEntry

    var body: some View {
        if entry.isSignedOut {
            WidgetSignedOutView()
        } else if family == .systemSmall {
            small
        } else {
            medium
        }
    }

    // MARK: - Layouts

    private var small: some View {
        VStack(spacing: 8) {
            completionRing
            if entry.isFromCache {
                StaleBadge(capturedAt: entry.snapshot.cacheDate(for: .goals))
            } else {
                Text(entry.snapshot.goals.isEmpty ? "No goals today" : "\(metGoals) of \(entry.snapshot.goals.count) goals met")
                    .font(.caption2)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var medium: some View {
        HStack(spacing: 14) {
            completionRing
                .frame(width: 74)

            if entry.snapshot.goals.isEmpty {
                Text("No goals are active today.")
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                VStack(alignment: .leading, spacing: 5) {
                    // Three rows is what fits at medium without the text
                    // shrinking; the count below owns the rest.
                    ForEach(entry.snapshot.goals.prefix(3)) { goal in
                        GoalRow(goal: goal)
                    }
                    if entry.snapshot.goals.count > 3 {
                        Text("+\(entry.snapshot.goals.count - 3) more")
                            .font(.caption2)
                            .foregroundStyle(Theme.Colors.tertiaryLabel)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay(alignment: .bottomTrailing) {
            if entry.isFromCache {
                StaleBadge(capturedAt: entry.snapshot.cacheDate(for: .goals))
            }
        }
    }

    // MARK: - Pieces

    /// The headline percentage, colored with the same gradient the web
    /// calendar uses so a day reads the same in both places.
    private var completionRing: some View {
        let percentage = entry.snapshot.displayPercentage

        return ZStack {
            Circle()
                .stroke(Theme.Colors.separator, lineWidth: 9)
            Circle()
                .trim(from: 0, to: min(max((percentage ?? 0) / 100, 0), 1))
                .stroke(
                    CompletionGradient.color(for: percentage ?? 0),
                    style: StrokeStyle(lineWidth: 9, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))

            Text(percentage.map { "\(Int($0.rounded()))%" } ?? "—")
                .font(.system(.title3, design: .rounded).weight(.bold))
                .minimumScaleFactor(0.5)
                .lineLimit(1)
                .padding(12)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Goal completion"))
        .accessibilityValue(Text(percentage.map { "\(Int($0.rounded())) percent" } ?? "Unavailable"))
    }

    private var metGoals: Int {
        entry.snapshot.goals.filter(\.status.isMet).count
    }
}

/// One goal: its code, a thin progress bar, and the time on it.
private struct GoalRow: View {
    let goal: TrackingSnapshot.Goal

    var body: some View {
        HStack(spacing: 6) {
            Text(goal.code)
                .font(.caption2.weight(.bold))
                .foregroundStyle(Color.bucket(goal.colorHex))
                .frame(width: 36, alignment: .leading)
                .lineLimit(1)

            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.Colors.separator)
                    Capsule()
                        .fill(tint)
                        // `.over` fills the bar: the goal is past its maximum,
                        // not partway to its minimum.
                        .frame(width: proxy.size.width * goal.barFraction)
                }
            }
            .frame(height: 5)

            Text(goal.formattedDuration)
                .font(.caption2.monospacedDigit())
                .foregroundStyle(Theme.Colors.secondaryLabel)
                .lineLimit(1)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("\(goal.name), \(goal.formattedDuration)"))
    }

    private var tint: Color {
        switch goal.status {
        case .over: Theme.Colors.over
        case .fail: Theme.Colors.danger
        case .complete: Color(hex: goal.colorHex) ?? Theme.Colors.success
        case .incomplete: Color(hex: goal.colorHex) ?? Theme.Colors.primary
        }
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
