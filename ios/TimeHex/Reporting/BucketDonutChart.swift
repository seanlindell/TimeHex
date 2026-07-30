//
//  BucketDonutChart.swift
//  TimeHex
//

import Charts
import SwiftUI

/// How a day's tracked time split across buckets — the equivalent of the
/// doughnut on the web's day page.
///
/// Each slice keeps its bucket's own colour rather than taking one from a chart
/// palette: a bucket is recognizable by colour everywhere else in the app, and
/// a chart that recoloured it would break that.
struct BucketDonutChart: View {
    let slices: [BucketSlice]
    var total: TimeInterval

    var body: some View {
        VStack(spacing: 16) {
            Chart(slices) { slice in
                SectorMark(
                    angle: .value("Duration", slice.duration),
                    innerRadius: .ratio(0.62),
                    angularInset: 1.5
                )
                .cornerRadius(3)
                .foregroundStyle(Color.bucket(slice.color))
            }
            .frame(height: 200)
            .chartBackground { _ in
                VStack(spacing: 2) {
                    Text(DurationFormatter.compact(seconds: total))
                        .font(Theme.Typography.duration.weight(.semibold))
                    Text("tracked")
                        .font(.caption)
                        .foregroundStyle(Theme.Colors.secondaryLabel)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(chartDescription))

            legend
        }
    }

    /// A legend rather than slice labels: bucket codes are short but the slices
    /// often aren't wide enough to hold them, and a legend keeps the small ones
    /// readable.
    private var legend: some View {
        VStack(spacing: 6) {
            ForEach(slices) { slice in
                HStack(spacing: 8) {
                    Circle()
                        .fill(Color.bucket(slice.color))
                        .frame(width: 10, height: 10)

                    Text(slice.name)
                        .font(.footnote)
                        .foregroundStyle(Theme.Colors.label)
                        .lineLimit(1)

                    Spacer(minLength: 8)

                    Text(percentText(slice))
                        .font(.caption)
                        .foregroundStyle(Theme.Colors.tertiaryLabel)

                    Text(DurationFormatter.compact(seconds: slice.duration))
                        .font(Theme.Typography.duration)
                        .foregroundStyle(Theme.Colors.secondaryLabel)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func percentText(_ slice: BucketSlice) -> String {
        guard total > 0 else { return "0%" }
        return "\(Int((slice.duration / total * 100).rounded()))%"
    }

    private var chartDescription: String {
        let parts = slices.map { "\($0.name) \(DurationFormatter.compact(seconds: $0.duration))" }
        return "Time by bucket: " + parts.joined(separator: ", ")
    }
}

#Preview("Donut") {
    BucketDonutChart(
        slices: [
            BucketSlice(bucketId: 1, code: "DW", name: "Deep Work", color: "#22c55e", duration: 14400),
            BucketSlice(bucketId: 2, code: "MTG", name: "Meetings", color: "#3b82f6", duration: 5400),
            BucketSlice(bucketId: nil, code: "—", name: "No bucket", color: nil, duration: 1800),
        ],
        total: 21600
    )
    .padding()
}
