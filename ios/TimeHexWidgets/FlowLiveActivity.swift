//
//  FlowLiveActivity.swift
//  TimeHexWidgets
//

import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// The running flow on the Lock Screen and in the Dynamic Island.
///
/// Nothing here re-renders on a timer: `FlowTimerText` is a system-drawn
/// interval, so the activity ticks with no updates from the app at all. The
/// only things that push an update are a change to the flow itself — read by
/// the app, by the background poll, or by the refresh button here — and the
/// stale date going by (see `FlowActivityController`).
struct FlowLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FlowActivityAttributes.self) { context in
            LockScreenFlowView(context: context)
                .widgetURL(URL(string: "timehex://track"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        BucketDot(colorHex: context.state.bucketColorHex, size: 9)
                        Text(context.state.bucketName)
                            .font(Theme.Typography.subheadlineStrong)
                            .lineLimit(1)
                    }
                    .padding(.leading, 4)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    FlowTimerText(start: context.state.startedAt)
                        .frame(maxWidth: 78, alignment: .trailing)
                        .foregroundStyle(Color.ink(context.state.bucketColorHex))
                        .padding(.trailing, 4)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 6) {
                        if let description = context.state.flowDescription {
                            Text(description)
                                .font(Theme.Typography.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                        if context.isStale {
                            StaleNotice()
                        }
                        HStack(spacing: 10) {
                            StopFlowButton(colorHex: context.state.bucketColorHex)
                            RefreshFlowButton(colorHex: context.state.bucketColorHex)
                        }
                    }
                }
            } compactLeading: {
                BucketDot(colorHex: context.state.bucketColorHex, size: 8)
            } compactTrailing: {
                FlowTimerText(start: context.state.startedAt, font: Theme.Typography.manrope(11, relativeTo: .caption2).monospacedDigit())
                    // The compact region is narrow; without a cap the timer
                    // pushes the island wider every time it gains a digit.
                    .frame(maxWidth: 44)
                    .foregroundStyle(Color.ink(context.state.bucketColorHex))
            } minimal: {
                BucketDot(colorHex: context.state.bucketColorHex, size: 8)
            }
            .keylineTint(Color.bucket(context.state.bucketColorHex))
            .widgetURL(URL(string: "timehex://track"))
        }
    }
}

/// The Lock Screen / banner presentation.
private struct LockScreenFlowView: View {
    let context: ActivityViewContext<FlowActivityAttributes>

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    BucketDot(colorHex: context.state.bucketColorHex, size: 9)
                    Text(context.state.bucketName)
                        .font(Theme.Typography.subheadlineStrong)
                        .lineLimit(1)
                }

                FlowTimerText(start: context.state.startedAt)
                    .foregroundStyle(Color.ink(context.state.bucketColorHex))

                if context.isStale {
                    StaleNotice()
                } else if let description = context.state.flowDescription {
                    Text(description)
                        .font(Theme.Typography.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }

            Spacer(minLength: 0)

            RefreshFlowButton(colorHex: context.state.bucketColorHex)
            StopFlowButton(colorHex: context.state.bucketColorHex)
        }
        .padding()
        .activityBackgroundTint(Color.tint(context.state.bucketColorHex))
        .activitySystemActionForegroundColor(Color.ink(context.state.bucketColorHex))
    }
}

/// Stops the flow server-side without opening the app.
///
/// `StopFlowIntent` is a `LiveActivityIntent`, so the tap wakes the app's
/// process rather than the widget extension — which is what lets the same run
/// both call `flow/stop` and take this activity down.
private struct StopFlowButton: View {
    let colorHex: String?

    var body: some View {
        Button(intent: StopFlowIntent()) {
            Label("Stop", systemImage: "stop.fill")
                .font(Theme.Typography.subheadlineStrong)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
        }
        .buttonStyle(.plain)
        .background(Color.bucket(colorHex).opacity(0.22), in: .capsule)
        .tint(Color.ink(colorHex))
        .accessibilityLabel(Text("Stop tracking"))
    }
}

/// Re-reads the flow without opening the app, for when the island doesn't
/// match what the web just did and the background poll hasn't caught up yet.
///
/// `RefreshFlowIntent` is a `LiveActivityIntent` like the stop button's, so the
/// same run that re-reads the flow may also update or end this activity.
private struct RefreshFlowButton: View {
    let colorHex: String?

    var body: some View {
        Button(intent: RefreshFlowIntent()) {
            Image(systemName: "arrow.clockwise")
                .font(Theme.Typography.subheadlineStrong)
                .padding(8)
        }
        .buttonStyle(.plain)
        .background(Color.bucket(colorHex).opacity(0.12), in: .circle)
        .tint(Color.ink(colorHex))
        .accessibilityLabel(Text("Refresh"))
    }
}

/// Shown once the content passes its stale date.
///
/// TimeHex has no push channel, so a flow stopped on the web can leave this
/// activity counting time that isn't being tracked until the next read. Rather
/// than let it lie, the activity admits it hasn't heard from the server lately
/// — and, since the fix is one read away, the notice itself is that read.
private struct StaleNotice: View {
    var body: some View {
        Button(intent: RefreshFlowIntent()) {
            Label("May be out of date — tap to refresh", systemImage: "exclamationmark.triangle.fill")
                .font(Theme.Typography.manrope(11, relativeTo: .caption2))
                .foregroundStyle(.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .buttonStyle(.plain)
    }
}
