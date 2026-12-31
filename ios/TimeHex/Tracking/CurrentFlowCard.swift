//
//  CurrentFlowCard.swift
//  TimeHex
//

import SwiftUI

/// The home screen's headline: what's running, and the controls for it.
///
/// The three ways to change a running flow are genuinely different operations
/// server-side, so they are three separate controls rather than one edit sheet:
///
/// - **Switch** (`flow/new`) banks the elapsed time as an entry and starts fresh.
/// - **Adjust** (`flow/replace`) rewrites the flow in place — for a flow started
///   in the wrong bucket, where the elapsed time should *not* be banked.
/// - **Split** (`flow/split`) banks time up to a chosen moment and carries on.
struct CurrentFlowCard: View {
    let flow: CurrentFlow
    /// The flow's tags, already expanded from ids by the store.
    let tags: [Tag]
    /// The account timezone, so "started at" reads the same as on the web.
    let timeZone: TimeZone
    /// Recently used buckets, for the one-tap starts on the idle card.
    let quickStartBuckets: [Bucket]
    /// False while a mutation is in flight or the device is offline.
    let canEdit: Bool

    var onStart: () -> Void
    var onQuickStart: (Int) -> Void
    var onSwitch: () -> Void
    var onAdjust: () -> Void
    var onSplit: () -> Void
    var onStop: () -> Void
    var onEditTags: () -> Void

    @Environment(\.locale) private var locale
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.verticalSizeClass) private var verticalSizeClass

    var body: some View {
        Group {
            if flow.isRunning, let start = flow.startDate {
                running(start: start)
            } else {
                idle
            }
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .modifier(FlowCardBlock(colorHex: flow.isRunning ? flow.timeBucketColor : nil, isRunning: flow.isRunning))
    }

    // MARK: - Running

    private func running(start: Date) -> some View {
        VStack(alignment: .leading, spacing: Theme.Metrics.rowSpacing) {
            if isWide {
                HStack(alignment: .top, spacing: 24) {
                    VStack(alignment: .leading, spacing: 4) {
                        bucket
                        tagRow
                    }
                    Spacer(minLength: 0)
                    elapsed(since: start, alignment: .trailing)
                }
            } else {
                bucket
                elapsed(since: start, alignment: .leading)
                tagRow
            }

            runningControls
        }
    }

    /// Room for the time beside the bucket. On a phone on its side, that is also
    /// what keeps Stop above the tab bar.
    private var isWide: Bool {
        !typeSize.isAccessibilitySize && (horizontalSizeClass == .regular || verticalSizeClass == .compact)
    }

    private var bucket: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(flow.timeBucketCode ?? "—")
                .font(Theme.Typography.manrope(32, .heavy, relativeTo: .title))
                .tracking(-1.2)
                .foregroundStyle(Color.ink(flow.timeBucketColor))
                .lineLimit(1)
                .minimumScaleFactor(0.6)

            Text(flow.timeBucketName ?? "No bucket")
                .font(Theme.Typography.headline)
                .foregroundStyle(Theme.Colors.highlighted)

            if let description = flow.description, !description.isEmpty {
                Text(description)
                    .font(Theme.Typography.subheadline)
                    .foregroundStyle(Theme.Colors.text)
                    .lineLimit(2)
            }
        }
    }

    /// Secondary text on the bucket's tint is `text`: `muted` is made for a panel,
    /// and a white bucket's tint in dark mode leaves it too faint to read.
    private func elapsed(since start: Date, alignment: HorizontalAlignment) -> some View {
        VStack(alignment: alignment, spacing: 0) {
            ElapsedTimerText(start: start)

            Text("Started \(ClockText.time(start, timeZone: timeZone, locale: locale))")
                .font(Theme.Typography.footnote)
                .foregroundStyle(Theme.Colors.text)
        }
    }

    private var tagRow: some View {
        Button(action: onEditTags) {
            HStack(spacing: 6) {
                Image(systemName: "tag")
                    .font(Theme.Typography.caption)
                    .foregroundStyle(Theme.Colors.text)

                if tags.isEmpty {
                    Text("Add Tags")
                        .font(Theme.Typography.footnoteStrong)
                        .foregroundStyle(Theme.Colors.text)
                } else {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 4) { tagChips }
                        VStack(alignment: .leading, spacing: 4) { tagChips }
                    }
                }
            }
            .frame(minHeight: 32)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(!canEdit)
        .accessibilityLabel(Text(tags.isEmpty ? "Add Tags" : "Edit Tags"))
    }

    private var tagChips: some View {
        ForEach(tags) { tag in
            TagChip(code: tag.code, colorHex: tag.color)
        }
    }

    var runningControls: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Theme.Metrics.rowSpacing) {
                stopButton(allowScaling: false)
                switchButton(allowScaling: false)
                moreMenu(compact: true)
            }

            VStack(spacing: Theme.Metrics.rowSpacing) {
                stopButton(allowScaling: false)

                HStack(spacing: Theme.Metrics.rowSpacing) {
                    switchButton(allowScaling: false)
                    moreMenu(compact: true)
                }
            }

            VStack(spacing: Theme.Metrics.rowSpacing) {
                stopButton(allowScaling: true)
                switchButton(allowScaling: true)
                moreMenu(compact: false)
            }
        }
        .disabled(!canEdit)
    }

    private func stopButton(allowScaling: Bool) -> some View {
        Button(role: .destructive, action: onStop) {
            controlLabel("Stop", systemImage: "stop.fill", allowScaling: allowScaling)
        }
        .buttonStyle(.themed(.danger))
    }

    private func switchButton(allowScaling: Bool) -> some View {
        Button(action: onSwitch) {
            controlLabel("Switch", systemImage: "arrow.left.arrow.right", allowScaling: allowScaling)
        }
        .buttonStyle(.themed(.raised))
    }

    @ViewBuilder
    private func controlLabel(
        _ title: LocalizedStringKey,
        systemImage: String,
        allowScaling: Bool
    ) -> some View {
        // An explicit HStack instead of `Label`: inside `ViewThatFits` or at
        // accessibility text sizes, iOS's default `Label` style can collapse to
        // icon-only and drop the button title completely. The first two
        // `ViewThatFits` tiers use `fixedSize` so buttons never wrap mid-word
        // or truncate (and stay matched in size); the final full-width fallback
        // scales down horizontally only if even the card width is too narrow.
        let content = HStack(spacing: 6) {
            Image(systemName: systemImage)
                .accessibilityHidden(true)
            Text(title)
                .lineLimit(1)
        }

        if allowScaling {
            content
                .fixedSize(horizontal: false, vertical: true)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity)
        } else {
            content
                .fixedSize(horizontal: true, vertical: false)
                .frame(maxWidth: .infinity)
        }
    }

    @ViewBuilder
    private func moreMenu(compact: Bool) -> some View {
        if compact {
            Menu {
                moreMenuActions
            } label: {
                Image(systemName: "ellipsis")
                    .font(.body.weight(.bold))
                    .foregroundStyle(Theme.Colors.highlighted)
                    .frame(width: 44, height: 44)
                    .background(Theme.Colors.panel, in: .rect(cornerRadius: Theme.Metrics.controlRadius))
            }
            .accessibilityLabel(Text("More timer actions"))
        } else {
            Menu {
                moreMenuActions
            } label: {
                controlLabel("More", systemImage: "ellipsis.circle", allowScaling: true)
            }
            .buttonStyle(.themed(.raised))
            .accessibilityLabel(Text("More timer actions"))
        }
    }

    @ViewBuilder
    private var moreMenuActions: some View {
        Button("Adjust Timer…", systemImage: "pencil", action: onAdjust)
        Button("Split Timer…", systemImage: "scissors", action: onSplit)
        Button("Edit Tags…", systemImage: "tag", action: onEditTags)
    }

    // MARK: - Idle

    private var idle: some View {
        VStack(alignment: .leading, spacing: Theme.Metrics.rowSpacing) {
            Text("Nothing running")
                .font(Theme.Typography.sectionTitle)
                .foregroundStyle(Theme.Colors.highlighted)

            Button(action: onStart) {
                Label("Start Tracking", systemImage: "play.fill")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.themed(isLarge: true))
            .disabled(!canEdit)

            if !quickStartBuckets.isEmpty {
                Text("Recent")
                    .font(Theme.Typography.footnoteStrong)
                    .foregroundStyle(Theme.Colors.muted)

                // One tap, for the buckets this device actually uses.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { quickStarts(fillsWidth: true) }
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) { quickStarts(fillsWidth: false) }
                    }
                    .scrollClipDisabled()
                }
            }
        }
    }

    private func quickStarts(fillsWidth: Bool) -> some View {
        ForEach(quickStartBuckets) { bucket in
            Button {
                onQuickStart(bucket.id)
            } label: {
                BucketChip(code: bucket.code, colorHex: bucket.color, fillsWidth: fillsWidth)
                    .fixedSize(horizontal: !fillsWidth, vertical: true)
                    .frame(minHeight: 44)
            }
            .buttonStyle(.plain)
            .disabled(!canEdit)
            .accessibilityLabel(Text("Start \(bucket.name)"))
        }
    }
}

/// While a timer runs, the card is the bucket's own block, as large as a bucket
/// is ever drawn. With nothing running it is a plain panel.
private struct FlowCardBlock: ViewModifier {
    let colorHex: String?
    let isRunning: Bool

    func body(content: Content) -> some View {
        if isRunning {
            content.bucketBlock(colorHex, radius: 24, outline: 4)
        } else {
            content.background(Theme.Colors.panel, in: .rect(cornerRadius: 24))
        }
    }
}

#Preview("Running") {
    CurrentFlowCard(
        flow: CurrentFlow(
            id: 12,
            startTime: Date().addingTimeInterval(-3725).timeIntervalSince1970,
            duration: 3725,
            description: "Wrote the networking layer",
            timeBucketId: 1,
            timeBucketName: "Deep Work",
            timeBucketCode: "DW",
            timeBucketColor: "#22c55e",
            code: "DW",
            textVersion: nil,
            isRunning: true,
            tags: [3]
        ),
        tags: [Tag(id: 3, name: "focus", code: "focus", color: "#8b5cf6", userId: 7)],
        timeZone: .current,
        quickStartBuckets: [],
        canEdit: true,
        onStart: {},
        onQuickStart: { _ in },
        onSwitch: {},
        onAdjust: {},
        onSplit: {},
        onStop: {},
        onEditTags: {}
    )
    .padding()
}

#Preview("Idle") {
    CurrentFlowCard(
        flow: .idle,
        tags: [],
        timeZone: .current,
        quickStartBuckets: [
            Bucket(id: 1, name: "Deep Work", code: "DW", color: "#22c55e", userId: 7, deleted: false),
            Bucket(id: 2, name: "Meetings", code: "MTG", color: "#3b82f6", userId: 7, deleted: false),
        ],
        canEdit: true,
        onStart: {},
        onQuickStart: { _ in },
        onSwitch: {},
        onAdjust: {},
        onSplit: {},
        onStop: {},
        onEditTags: {}
    )
    .padding()
}
