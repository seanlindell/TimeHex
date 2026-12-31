//
//  WatchDayView.swift
//  TimeHexWatch
//

import SwiftUI

/// One day: its score, its goals and its entries. The buttons beside the date
/// walk to other days.
struct WatchDayView: View {
    let store: WatchDayStore
    @Environment(\.locale) private var locale

    var body: some View {
        List {
            dayPicker
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))

            if let report = store.report {
                if store.loadError != nil {
                    WatchStaleNote()
                        .listRowBackground(Color.clear)
                }
                goals(report)
                entries(report)
            } else if let error = store.loadError {
                Text(error.userMessage)
                    .font(.footnote)
                Button("Try again") {
                    Task { await store.load() }
                }
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
            }
        }
        .listSectionSpacing(.compact)
        .navigationTitle("Day")
    }

    private var dayPicker: some View {
        HStack(spacing: 0) {
            stepButton("Previous day", symbol: "chevron.left", days: -1)
            Button { store.showToday() } label: {
                Text(store.title(locale: locale))
                    .font(.headline)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .frame(maxWidth: .infinity)
            }
            .disabled(store.isToday)
            .foregroundStyle(Theme.Colors.label)
            .accessibilityHint(store.isToday ? "" : "Goes back to today")
            stepButton("Next day", symbol: "chevron.right", days: 1)
                .disabled(store.isToday)
        }
        // Separate buttons: a list row otherwise takes the tap for all three.
        .buttonStyle(.borderless)
        .tint(Theme.Colors.primary)
    }

    /// An arrow with the whole height of the row to tap.
    private func stepButton(_ title: String, symbol: String, days: Int) -> some View {
        Button { store.step(by: days) } label: {
            Image(systemName: symbol)
                .fontWeight(.semibold)
                .frame(width: 40, height: 40)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(Text(title))
    }

    private func goals(_ report: WatchDayReport) -> some View {
        Section {
            if report.goals.isEmpty {
                Text("No goals this day.")
                    .foregroundStyle(Theme.Colors.secondaryLabel)
            }
            ForEach(report.goals) { WatchGoalRow(goal: $0) }
        } header: {
            HStack {
                Text("Goals")
                Spacer()
                if let percentage = report.percentage {
                    Text(CompletionGradient.text(percentage, locale: locale))
                        .foregroundStyle(CompletionGradient.color(for: percentage))
                        .accessibilityLabel(Text("Day score \(CompletionGradient.text(percentage, locale: locale))"))
                }
            }
        }
    }

    private func entries(_ report: WatchDayReport) -> some View {
        Section {
            if report.entries.isEmpty {
                Text(store.isToday ? "Nothing tracked yet today." : "Nothing tracked this day.")
                    .foregroundStyle(Theme.Colors.secondaryLabel)
            }
            ForEach(report.entries) { WatchEntryRow(entry: $0, timeZone: store.timeZone) }
        } header: {
            HStack {
                Text("Entries")
                Spacer()
                if !report.entries.isEmpty {
                    Text(DurationFormatter.compact(seconds: report.entries.reduce(0) { $0 + $1.ownedDuration }))
                }
            }
        }
    }
}

/// A goal's progress in the iPhone widget's words ("40m left", "Met").
struct WatchGoalRow: View {
    let goal: TrackingSnapshot.Goal

    private var tone: Color {
        switch goal.status {
        case .complete: Theme.Colors.success
        case .over: Theme.Colors.over
        case .fail: Theme.Colors.danger
        case .incomplete: Theme.Colors.secondaryLabel
        }
    }

    var body: some View {
        let summary = GoalWidgetFormatting.statusSummary(for: goal)
        VStack(alignment: .leading, spacing: 3) {
            Text(goal.name)
                .lineLimit(1)
            Text(GoalWidgetFormatting.trackedAgainstTargetText(for: goal))
                .font(.footnote.monospacedDigit())
                .foregroundStyle(Theme.Colors.secondaryLabel)
            ProgressView(value: goal.barFraction)
                .tint(Color.bucket(goal.colorHex))
            HStack(spacing: 3) {
                if let symbol = summary.symbolName {
                    Image(systemName: symbol)
                }
                Text(summary.text)
            }
            .font(.caption2)
            .foregroundStyle(tone)
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(GoalWidgetFormatting.largeAccessibilityLabel(for: goal)))
    }
}

struct WatchEntryRow: View {
    let entry: Entry
    let timeZone: TimeZone
    @Environment(\.locale) private var locale

    var body: some View {
        let range = EntryTimeRange(entry: entry, accountZone: timeZone, locale: locale)
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                BucketChip(code: entry.timeBucketCode ?? "—", colorHex: entry.timeBucketColor, size: .compact)
                Spacer()
                Text(DurationFormatter.compact(seconds: entry.ownedDuration))
                    .font(.body.monospacedDigit())
            }
            if let description = entry.description, !description.isEmpty {
                Text(description)
                    .font(.footnote)
                    .lineLimit(2)
            }
            Text(DayOffsetMarker.appended(to: range.clockRange, offset: range.dayOffset))
                .font(.caption2)
                .foregroundStyle(Theme.Colors.secondaryLabel)
                .accessibilityLabel(Text(DayOffsetMarker.spoken(range.clockRange, offset: range.dayOffset)))
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }
}
