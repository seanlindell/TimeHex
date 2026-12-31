//
//  BucketBars.swift
//  TimeHex
//

import SwiftUI

/// A bar in a color a person picked. The hairline keeps white visible on a
/// light track and black on a dark one.
struct UserColorBar: View {
    let colorHex: String?
    /// 0...1 of the width it is given.
    let fraction: Double
    /// Where to draw a target on it, each 0...1.
    var marks: [Double] = []

    private static let height: CGFloat = 8
    private static let markHeight: CGFloat = 16

    var body: some View {
        GeometryReader { geometry in
            let width = geometry.size.width
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(Theme.Colors.inset)
                    .frame(height: Self.height)

                if fraction > 0 {
                    Capsule()
                        .fill(Color.bucket(colorHex))
                        .overlay(Capsule().strokeBorder(Theme.Colors.muted.opacity(0.4), lineWidth: 1))
                        .frame(width: min(width, max(Self.height, width * min(fraction, 1))), height: Self.height)
                }

                ForEach(marks, id: \.self) { mark in
                    Capsule()
                        .fill(Theme.Colors.highlighted)
                        .frame(width: 2, height: Self.markHeight)
                        .offset(x: min(max(0, width * mark - 1), max(0, width - 2)))
                }
            }
            .frame(maxHeight: .infinity)
        }
        .frame(height: marks.isEmpty ? Self.height : Self.markHeight)
        .accessibilityHidden(true)
    }
}

/// How a day's tracked time split across buckets: one bar each, against the largest.
struct BucketBars: View {
    let slices: [BucketSlice]
    let total: TimeInterval

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(spacing: 14) {
            ForEach(slices) { slice in
                HStack(spacing: 12) {
                    if !typeSize.isAccessibilitySize {
                        ChipColumn(code: slice.code, colorHex: slice.color)
                    }

                    VStack(alignment: .leading, spacing: 5) {
                        Text(slice.name)
                            .font(Theme.Typography.subheadlineStrong)
                            .foregroundStyle(Theme.Colors.highlighted)
                            .lineLimit(typeSize.isAccessibilitySize ? 3 : 2)
                        UserColorBar(colorHex: slice.color, fraction: slice.duration / largest)
                    }

                    VStack(alignment: .trailing, spacing: 1) {
                        Text(DurationFormatter.compact(seconds: slice.duration))
                            .font(Theme.Typography.manrope(14.5, .bold, relativeTo: .subheadline).monospacedDigit())
                            .foregroundStyle(Theme.Colors.highlighted)
                        Text(share(slice))
                            .font(Theme.Typography.caption)
                            .foregroundStyle(Theme.Colors.muted)
                    }
                    .frame(minWidth: 58, alignment: .trailing)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("\(slice.name), \(DurationFormatter.compact(seconds: slice.duration)), \(share(slice))"))
            }
        }
    }

    private var largest: TimeInterval {
        max(slices.map(\.duration).max() ?? 1, 1)
    }

    private func share(_ slice: BucketSlice) -> String {
        guard total > 0 else { return "0%" }
        return "\(Int((slice.duration / total * 100).rounded()))%"
    }
}

#Preview("Bars") {
    BucketBars(
        slices: [
            BucketSlice(bucketId: 1, code: "SLP", name: "Sleep", color: "#ffffff", duration: 14400),
            BucketSlice(bucketId: 2, code: "MTG", name: "Meetings", color: "#3b82f6", duration: 5400),
            BucketSlice(bucketId: nil, code: "—", name: "No bucket", color: nil, duration: 1800),
        ],
        total: 21600
    )
    .padding()
}
