//
//  HourlyHeatmapGrid.swift
//  TimeHex
//

import SwiftUI

/// Which bucket most often owned each hour of the day over a month.
///
/// Two layouts, as on the web: one column showing the whole week combined, or
/// seven columns split by day of week. Split is the interesting view but needs
/// the width, so the combined column is the default on a phone.
struct HourlyHeatmapGrid: View {
    let heatmap: HourlyHeatmap
    @State private var splitByDay = false
    /// Set by tapping a cell — there is no hover on iOS, so the bucket name
    /// appears under the grid instead of in a tooltip.
    @State private var selection: HeatmapBucket?

    private static let dayInitials = ["S", "M", "T", "W", "T", "F", "S"]

    private var columnCount: Int {
        splitByDay ? 7 : 1
    }

    var body: some View {
        VStack(spacing: 12) {
            Toggle("Split by day", isOn: $splitByDay)
                .font(.subheadline)

            if !heatmap.hasData {
                Text("No time tracked in this month.")
                    .font(.footnote)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 20)
            } else {
                grid
                selectionLabel
                legend
            }
        }
    }

    private var grid: some View {
        VStack(spacing: 2) {
            HStack(spacing: 2) {
                hourGutter(Text(""))
                ForEach(0 ..< columnCount, id: \.self) { column in
                    Text(splitByDay ? Self.dayInitials[column] : "All")
                        .font(.caption2)
                        .foregroundStyle(Theme.Colors.tertiaryLabel)
                        .frame(maxWidth: .infinity)
                }
            }

            ForEach(0 ..< 24, id: \.self) { hour in
                HStack(spacing: 2) {
                    hourGutter(Text(hourLabel(hour)))

                    ForEach(0 ..< columnCount, id: \.self) { column in
                        cell(hour: hour, dayIndex: splitByDay ? column : nil)
                    }
                }
            }
        }
        // The combined view is a single column; left at full width it would be
        // a strip of enormous squares.
        .frame(maxWidth: splitByDay ? .infinity : 220)
    }

    private func hourGutter(_ label: Text) -> some View {
        label
            .font(.caption2)
            .foregroundStyle(Theme.Colors.tertiaryLabel)
            .lineLimit(1)
            .minimumScaleFactor(0.65)
            .frame(width: 52, alignment: .trailing)
    }

    private func cell(hour: Int, dayIndex: Int?) -> some View {
        let bucket = heatmap.bucket(hour: hour, dayIndex: dayIndex)

        return RoundedRectangle(cornerRadius: 3)
            .fill(bucket.map { Color.bucket($0.color) } ?? Theme.Colors.elevated)
            .frame(height: 14)
            .frame(maxWidth: .infinity)
            .onTapGesture {
                selection = bucket
            }
            .accessibilityLabel(Text(cellDescription(hour: hour, dayIndex: dayIndex, bucket: bucket)))
    }

    @ViewBuilder
    private var selectionLabel: some View {
        if let selection {
            HStack(spacing: 6) {
                Circle()
                    .fill(Color.bucket(selection.color))
                    .frame(width: 10, height: 10)
                Text(selection.name)
                    .font(.footnote)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
            }
        }
    }

    private var legend: some View {
        // Wraps: a month can easily involve more buckets than fit on one line.
        FlowLayout(spacing: 10) {
            ForEach(heatmap.buckets) { bucket in
                HStack(spacing: 5) {
                    Circle()
                        .fill(Color.bucket(bucket.color))
                        .frame(width: 8, height: 8)
                    Text(bucket.name)
                        .font(.caption)
                        .foregroundStyle(Theme.Colors.secondaryLabel)
                }
            }
        }
    }

    /// Hour of day in the user's own 12/24-hour preference.
    private func hourLabel(_ hour: Int) -> String {
        var style = Date.FormatStyle().hour()
        style.timeZone = .gmt
        return Date(timeIntervalSince1970: Double(hour * 3600)).formatted(style)
    }

    private func cellDescription(hour: Int, dayIndex: Int?, bucket: HeatmapBucket?) -> String {
        let when = dayIndex.map { "\(Self.dayInitials[$0]) " } ?? ""
        return "\(when)\(hourLabel(hour)): \(bucket?.name ?? "nothing tracked")"
    }
}

/// Wrapping horizontal stack, for the legend.
///
/// Hand-rolled because the built-in equivalents don't wrap: `HStack` overflows
/// and `LazyVGrid` would force every chip into the same column width, which
/// looks wrong for labels of very different lengths.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let rows = arrange(subviews: subviews, in: width)
        let height = rows.reduce(0) { $0 + $1.height } + spacing * CGFloat(max(rows.count - 1, 0))
        return CGSize(width: proposal.width ?? rows.map(\.width).max() ?? 0, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        let rows = arrange(subviews: subviews, in: bounds.width)
        let width = bounds.width
        var rowTop = bounds.minY

        for row in rows {
            var leading = bounds.minX
            for index in row.indices {
                let size = subviews[index].sizeThatFits(ProposedViewSize(width: width.isFinite ? width : nil, height: nil))
                subviews[index].place(
                    // Centred within the row, so chips of different heights
                    // sit on a common midline rather than a common top edge.
                    at: CGPoint(x: leading, y: rowTop + (row.height - size.height) / 2),
                    proposal: ProposedViewSize(size)
                )
                leading += size.width + spacing
            }
            rowTop += row.height + spacing
        }
    }

    private struct Row {
        var indices: [Int] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private func arrange(subviews: Subviews, in width: CGFloat) -> [Row] {
        var rows: [Row] = []
        var current = Row()

        for index in subviews.indices {
            let size = subviews[index].sizeThatFits(ProposedViewSize(width: width.isFinite ? width : nil, height: nil))
            let needed = current.indices.isEmpty ? size.width : current.width + spacing + size.width

            if needed > width, !current.indices.isEmpty {
                rows.append(current)
                current = Row()
                current.indices = [index]
                current.width = size.width
                current.height = size.height
            } else {
                current.indices.append(index)
                current.width = needed
                current.height = max(current.height, size.height)
            }
        }

        if !current.indices.isEmpty {
            rows.append(current)
        }
        return rows
    }
}
