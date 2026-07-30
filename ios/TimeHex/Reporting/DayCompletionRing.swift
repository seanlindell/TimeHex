//
//  DayCompletionRing.swift
//  TimeHex
//

import SwiftUI

/// A day's overall goal-completion percentage, drawn as a ring in the same
/// red→cyan gradient colour the web uses for the number.
///
/// Not `ProgressRing`: that one is per-goal and colours itself by
/// met/over/missed, while this is a single 0–100 figure whose *colour* is the
/// message. The percentage is also unbounded in both directions — a day of
/// overshot maximums goes negative — so the arc is clamped for drawing while
/// the label keeps the true value.
struct DayCompletionRing: View {
    let percentage: Double
    var size: CGFloat = 160
    var lineWidth: CGFloat = 12
    var caption: String?

    private var clamped: Double {
        min(max(percentage, 0), 100) / 100
    }

    private var tint: Color {
        CompletionGradient.color(for: percentage)
    }

    var body: some View {
        VStack(spacing: 8) {
            ZStack {
                Circle()
                    .stroke(Theme.Colors.separator, lineWidth: lineWidth)

                Circle()
                    .trim(from: 0, to: clamped)
                    .stroke(tint, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(.easeOut(duration: 0.3), value: clamped)

                Text(CompletionGradient.text(percentage))
                    .font(.system(size: size * 0.17, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(Theme.Colors.label)
                    .minimumScaleFactor(0.5)
                    .lineLimit(1)
                    .padding(lineWidth * 2)
            }
            .frame(width: size, height: size)

            if let caption {
                Text(caption)
                    .font(.subheadline)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Goal completion \(CompletionGradient.text(percentage))"))
    }
}

#Preview("Completion rings") {
    HStack(spacing: 24) {
        DayCompletionRing(percentage: 18.4, size: 120, caption: "Goal Progress")
        DayCompletionRing(percentage: 76.5, size: 120, caption: "Goal Progress")
        DayCompletionRing(percentage: 100, size: 120, caption: "Goal Progress")
    }
    .padding()
}
