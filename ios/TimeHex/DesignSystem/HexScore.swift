//
//  HexScore.swift
//  TimeHex
//

import SwiftUI

/// The brand's hexagon, from its top corner clockwise, where a clock's twelve is.
struct Hexagon: Shape {
    func path(in rect: CGRect) -> Path {
        // The web's outline, on its 100 by 106 canvas.
        let corners = [(50.0, 6.0), (91, 29.5), (91, 76.5), (50, 100), (9, 76.5), (9, 29.5)]
        var path = Path()
        path.addLines(corners.map { corner in
            CGPoint(x: rect.minX + rect.width * corner.0 / 100, y: rect.minY + rect.height * corner.1 / 106)
        })
        path.closeSubpath()
        return path
    }
}

/// A day's score: the hexagon's outline fills clockwise, in the score's color.
///
/// The same shape at every size, large on a day and small for each day of a
/// month. The number is ordinary text inside it, so the color never stands
/// alone and never has to pass as text. A day of overshot maximums scores below
/// zero: the outline stays empty and the number keeps the true value.
struct HexScore<Label: View>: View {
    let percentage: Double?
    var width: CGFloat
    var lineWidth: CGFloat
    @ViewBuilder var label: Label

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var filled: Double {
        min(max(percentage ?? 0, 0), 100) / 100
    }

    var body: some View {
        ZStack {
            Hexagon()
                .stroke(Theme.Colors.inset, style: StrokeStyle(lineWidth: lineWidth, lineJoin: .round))

            if let percentage, filled > 0 {
                Hexagon()
                    .trim(from: 0, to: filled)
                    .stroke(
                        CompletionGradient.color(for: percentage),
                        style: StrokeStyle(lineWidth: lineWidth, lineCap: .round, lineJoin: .round)
                    )
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.6), value: filled)
            }

            label
        }
        .frame(width: width, height: width * 1.06)
    }
}

/// The day's score with what goes into it beside it, as on the web's day page.
struct ScoreSummary: View {
    let percentage: Double
    let metCount: Int
    let goalCount: Int
    /// The day it is about, where the screen's title doesn't say.
    var date: String?
    /// What was tracked, when the screen knows it.
    var tracked: TimeInterval?

    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .title) private var width: CGFloat = 112

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
            : AnyLayout(HStackLayout(spacing: 20))

        layout {
            HexScore(percentage: percentage, width: min(width, 200), lineWidth: min(width, 200) * 0.08) {
                Text(ScoreText.short(percentage))
                    .font(.custom(ManropeWeight.heavy.rawValue, fixedSize: min(width, 200) * 0.235))
                    .tracking(-1)
                    .foregroundStyle(Theme.Colors.highlighted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .padding(.horizontal, width * 0.16)
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("Goal progress")
                    .font(Theme.Typography.sectionTitle)
                    .foregroundStyle(Theme.Colors.highlighted)
                if let date {
                    Text(date).foregroundStyle(Theme.Colors.muted)
                }
                Text("\(metCount) of \(goalCount) goals met")
                    .foregroundStyle(Theme.Colors.muted)
                if let tracked {
                    Text("\(Text(DurationFormatter.compact(seconds: tracked)).foregroundStyle(Theme.Colors.highlighted).bold()) tracked")
                        .foregroundStyle(Theme.Colors.muted)
                }
            }
            .font(Theme.Typography.subheadline)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(spoken))
    }

    private var spoken: String {
        [
            "Goal completion \(CompletionGradient.text(percentage))",
            date,
            "\(metCount) of \(goalCount) goals met",
            tracked.map { "\(DurationFormatter.compact(seconds: $0)) tracked" },
        ]
        .compactMap(\.self)
        .joined(separator: ", ")
    }
}

nonisolated enum ScoreText {
    /// Whole percent, rounded down as on the web, so 99.9 doesn't read as a perfect day.
    static func short(_ percentage: Double) -> String {
        "\(Int(percentage.rounded(.down)))%"
    }
}

#Preview("Scores") {
    VStack(alignment: .leading, spacing: 24) {
        ScoreSummary(percentage: 83.8, metCount: 3, goalCount: 5, tracked: 45420)
        ScoreSummary(percentage: 100, metCount: 5, goalCount: 5)
        ScoreSummary(percentage: -12, metCount: 0, goalCount: 5)
    }
    .padding()
}
