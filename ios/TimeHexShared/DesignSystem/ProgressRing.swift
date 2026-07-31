//
//  ProgressRing.swift
//  TimeHex
//

import SwiftUI

/// Circular goal-progress indicator.
///
/// Fill is progress toward the goal's *minimum*; a goal that has run past its
/// maximum is drawn in the "over" color rather than as an overfull ring, which
/// matches how the web reports `status == "over"`.
struct ProgressRing: View {
    /// 0...1. Values outside the range are clamped.
    let progress: Double
    var status: GoalStatusValue = .incomplete
    var colorHex: String?
    var lineWidth: CGFloat = 10
    var label: String?

    private var clamped: Double {
        min(max(progress, 0), 1)
    }

    private var tint: Color {
        switch status {
        case .over: Theme.Colors.over
        // A finished day that never met the goal — a miss, like `.over`, but in
        // the other direction, so it gets the danger colour rather than the
        // goal's own.
        case .fail: Theme.Colors.danger
        case .complete: Color(hex: colorHex) ?? Theme.Colors.success
        case .incomplete: Color(hex: colorHex) ?? Theme.Colors.primary
        }
    }

    var body: some View {
        ZStack {
            Circle()
                .stroke(Theme.Colors.separator, lineWidth: lineWidth)

            Circle()
                // `status == .over` means the ring is conceptually full.
                .trim(from: 0, to: status == .over ? 1 : clamped)
                .stroke(tint, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(.easeOut(duration: 0.3), value: clamped)

            if let label {
                Text(label)
                    .font(Theme.Typography.duration)
                    .foregroundStyle(Theme.Colors.label)
                    .minimumScaleFactor(0.5)
                    .padding(lineWidth * 1.6)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(accessibilityDescription))
    }

    private var accessibilityDescription: String {
        switch status {
        case .over: "Over goal"
        case .fail: "Goal missed"
        case .complete: "Goal complete"
        case .incomplete: "\(Int(clamped * 100)) percent of goal"
        }
    }
}

#Preview("Rings") {
    HStack(spacing: 20) {
        ProgressRing(progress: 0.35, colorHex: "#22c55e", label: "35%")
        ProgressRing(progress: 1, status: .complete, colorHex: "#22c55e", label: "2h")
        ProgressRing(progress: 1, status: .over, label: "3h")
    }
    .frame(height: 90)
    .padding()
}
