//
//  CurrentFlowWidget.swift
//  TimeHexWidgets
//

import AppIntents
import SwiftUI
import WidgetKit

/// What's running, and one tap to change it.
///
/// The interactive half is the point: starting the day's first flow shouldn't
/// need the app opened, and stopping one you forgot about shouldn't either.
/// Both buttons run App Intents, so the same code path serves Siri.
struct CurrentFlowWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "net.timehex.widget.currentFlow", provider: TrackingTimelineProvider()) { entry in
            CurrentFlowWidgetView(entry: entry)
                .containerBackground(Theme.Colors.background, for: .widget)
        }
        .configurationDisplayName("Current Flow")
        .description("See what you're tracking, and start or stop a flow.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct CurrentFlowWidgetView: View {
    @Environment(\.widgetFamily) private var family

    let entry: TrackingEntry

    var body: some View {
        if entry.isSignedOut {
            WidgetSignedOutView()
        } else if let flow = entry.snapshot.flow {
            running(flow)
        } else {
            idle
        }
    }

    // MARK: - Running

    private func running(_ flow: TrackingSnapshot.Flow) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                BucketDot(colorHex: flow.colorHex)
                Text(flow.bucketName)
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
                Spacer(minLength: 0)
            }

            FlowTimerText(start: flow.startedAt)
                .foregroundStyle(Theme.Colors.label)

            if let description = flow.description, family != .systemSmall {
                Text(description)
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
                    .lineLimit(1)
            }

            Spacer(minLength: 0)

            HStack(spacing: 8) {
                Button(intent: StopFlowIntent(expectedStartTime: Epoch.seconds(from: flow.startedAt))) {
                    Label("Stop", systemImage: "stop.fill")
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(Theme.Colors.danger.opacity(0.18), in: .capsule)
                }
                .buttonStyle(.plain)
                .tint(Theme.Colors.danger)

                if entry.isFromCache {
                    StaleBadge(capturedAt: entry.snapshot.capturedAt(of: .flow))
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    // MARK: - Idle

    private var idle: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 4) {
                Text("Not tracking")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.Colors.secondaryLabel)
                Spacer(minLength: 0)
                if entry.isFromCache {
                    StaleBadge(capturedAt: entry.snapshot.capturedAt(of: .flow))
                }
            }

            if quickStart.isEmpty {
                Text("Start a flow in the app to see your buckets here.")
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.tertiaryLabel)
            } else {
                // Small fits two tiles without the names truncating to initials;
                // medium fits four in two columns.
                let columns = family == .systemSmall ? 1 : 2
                LazyVGrid(
                    columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: columns),
                    spacing: 6
                ) {
                    ForEach(quickStart) { bucket in
                        QuickStartButton(bucket: bucket)
                    }
                }
            }

            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var quickStart: [TrackingSnapshot.QuickStartBucket] {
        Array(entry.snapshot.quickStartBuckets.prefix(family == .systemSmall ? 2 : 4))
    }
}

#Preview("Running", as: .systemSmall) {
    CurrentFlowWidget()
} timeline: {
    TrackingEntry.placeholder()
}

#Preview("Idle", as: .systemMedium) {
    CurrentFlowWidget()
} timeline: {
    TrackingEntry(
        date: Date(),
        snapshot: TrackingSnapshot(
            flow: nil,
            goals: TrackingSnapshot.preview.goals,
            overallPercentage: 42,
            quickStartBuckets: TrackingSnapshot.preview.quickStartBuckets,
            capturedAt: Date()
        ),
        isSignedOut: false,
        isFromCache: false
    )
}
