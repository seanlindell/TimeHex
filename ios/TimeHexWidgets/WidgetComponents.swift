//
//  WidgetComponents.swift
//  TimeHexWidgets
//

import AppIntents
import SwiftUI
import WidgetKit

/// Elapsed time that ticks without any timeline reloads.
///
/// `Text(timerInterval:)` is rendered by the system, which advances it every
/// second in a widget, on the Lock Screen, and in the Dynamic Island — the
/// alternative, a timeline entry per second, would exhaust WidgetKit's daily
/// budget in under a minute.
///
/// The range needs an end date, so it gets one a week out: past that the
/// reading stops advancing, which is a better failure than a flow that has run
/// for eight days looking like it just started.
struct FlowTimerText: View {
    let start: Date
    var font: Font = Theme.Typography.manrope(24, .heavy, relativeTo: .title2)

    var body: some View {
        Text(timerInterval: start ... start.addingTimeInterval(60 * 60 * 24 * 7), countsDown: false)
            .font(font)
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.6)
    }
}

/// The colored dot the app uses for a bucket, sized for a widget row.
struct BucketDot: View {
    let colorHex: String?
    var size: CGFloat = 10

    var body: some View {
        Circle()
            .fill(Color.bucket(colorHex))
            .overlay(Circle().strokeBorder(Theme.Colors.muted.opacity(0.4), lineWidth: 0.5))
            .frame(width: size, height: size)
    }
}

/// A bucket the user can start from the Home Screen.
///
/// The whole tile is the button rather than a small play glyph: at widget sizes
/// a 44pt target is most of the tile anyway, and a mis-tap that starts the
/// wrong flow is annoying to undo.
struct QuickStartButton: View {
    let bucket: TrackingSnapshot.QuickStartBucket

    var body: some View {
        Button(intent: QuickStartFlowIntent(bucket: bucket)) {
            HStack(spacing: 6) {
                BucketDot(colorHex: bucket.colorHex, size: 8)
                Text(bucket.name)
                    .font(Theme.Typography.caption)
                    .lineLimit(1)
                    .foregroundStyle(Color.ink(bucket.colorHex))
                    .minimumScaleFactor(0.8)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 9)
            .padding(.vertical, 7)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.tint(bucket.colorHex), in: .rect(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color.edge(bucket.colorHex), lineWidth: 1.5))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Start \(bucket.name)"))
    }
}

/// What every widget shows when there is no account to draw: an invitation to
/// open the app, not an error.
struct WidgetSignedOutView: View {
    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: "person.crop.circle.badge.questionmark")
                .font(.title2)
                .foregroundStyle(Theme.Colors.muted)
            Text("Open TimeHex to sign in")
                .font(Theme.Typography.caption)
                .foregroundStyle(Theme.Colors.muted)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Marks a reading that came from the cache rather than the server, so a widget
/// showing an hour-old flow doesn't claim to be live.
struct StaleBadge: View {
    let capturedAt: Date?
    var alignment: TextAlignment = .leading

    var body: some View {
        Group {
            if let capturedAt {
                Text("\(Image(systemName: "wifi.slash").renderingMode(.template)) \(capturedAt, style: .relative)")
                    .accessibilityLabel(Text("Offline, updated \(capturedAt, style: .relative) ago"))
            } else {
                Text("\(Image(systemName: "wifi.slash").renderingMode(.template)) Offline")
                    .accessibilityLabel(Text("Offline"))
            }
        }
        .font(.system(size: 10))
        .foregroundStyle(Theme.Colors.muted)
        .multilineTextAlignment(alignment)
        .lineLimit(1)
    }
}
