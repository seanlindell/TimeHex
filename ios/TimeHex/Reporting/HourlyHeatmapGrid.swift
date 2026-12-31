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
    @Environment(\.locale) private var locale
    @State private var splitByDay = false
    /// The hour that was tapped in the split view. Its bucket is named under its
    /// row, since a phone has no hover and the cells have no room for a name.
    @State private var selection: Slot?
    @ScaledMetric(relativeTo: .caption) private var rowHeight: CGFloat = 24

    private struct Slot: Hashable {
        var hour: Int
        var day: Int
    }

    private var columnCount: Int {
        splitByDay ? 7 : 1
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Toggle("Split by day", isOn: $splitByDay)
                .font(Theme.Typography.subheadline)

            if !heatmap.hasData {
                Text("No time tracked in this month.")
                    .font(Theme.Typography.footnote)
                    .foregroundStyle(Theme.Colors.muted)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 20)
            } else {
                grid
                legend
            }
        }
    }

    private var grid: some View {
        VStack(spacing: 0) {
            if splitByDay {
                HStack(spacing: 0) {
                    hourGutter(Text(""))
                    ForEach(0 ..< columnCount, id: \.self) { column in
                        Text(HeatmapWeekday.initial(column, locale: locale))
                            .font(Theme.Typography.captionStrong)
                            .foregroundStyle(Theme.Colors.muted)
                            .frame(maxWidth: .infinity)
                    }
                }
                .accessibilityHidden(true)
            }

            ForEach(0 ..< 24, id: \.self) { hour in
                HStack(spacing: 0) {
                    hourGutter(Text(ClockText.hour(hour, locale: locale)))
                        .accessibilityHidden(true)

                    if splitByDay {
                        ForEach(0 ..< columnCount, id: \.self) { dayCell(Slot(hour: hour, day: $0)) }
                    } else {
                        weekBar(hour: hour)
                    }
                }
                if splitByDay, let selection, selection.hour == hour {
                    detail(of: selection)
                }
            }
        }
    }

    private func hourGutter(_ label: Text) -> some View {
        label
            .font(Theme.Typography.caption)
            .foregroundStyle(Theme.Colors.muted)
            .lineLimit(1)
            .minimumScaleFactor(0.65)
            .frame(width: 46, alignment: .trailing)
            .padding(.trailing, 6)
    }

    /// The whole week's hour has room for the bucket's name, written once for a
    /// run of hours it holds.
    private func weekBar(hour: Int) -> some View {
        let bucket = heatmap.bucket(hour: hour)
        let continues = hour > 0 && bucket != nil && heatmap.bucket(hour: hour - 1) == bucket

        return fill(bucket)
            .overlay(alignment: .leading) {
                if let bucket, !continues {
                    Text(bucket.name)
                        .font(Theme.Typography.captionStrong)
                        .foregroundStyle(Color.inkOn(bucket.color))
                        .lineLimit(1)
                        .padding(.horizontal, 8)
                }
            }
            .frame(height: rowHeight)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(description(hour: hour, day: nil)))
    }

    private func dayCell(_ slot: Slot) -> some View {
        let isSelected = selection == slot

        return Button {
            selection = isSelected ? nil : slot
        } label: {
            fill(heatmap.bucket(hour: slot.hour, dayIndex: slot.day))
                .overlay {
                    if isSelected {
                        RoundedRectangle(cornerRadius: 4).strokeBorder(Theme.Colors.highlighted, lineWidth: 2)
                    }
                }
                .frame(height: rowHeight)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(description(hour: slot.hour, day: slot.day)))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func fill(_ bucket: HeatmapBucket?) -> some View {
        RoundedRectangle(cornerRadius: 4)
            .fill(bucket.map { Color.bucket($0.color) } ?? Theme.Colors.inset.opacity(0.5))
            // White on a white panel needs an edge; for most colors it is the color itself.
            .strokeBorder(bucket.map { Color.edge($0.color) } ?? .clear, lineWidth: 1)
            .padding(1)
    }

    /// What the tapped hour holds, with full-size buttons to the days beside it:
    /// a cell is as small as a seventh of the width makes it.
    private func detail(of slot: Slot) -> some View {
        let bucket = heatmap.bucket(hour: slot.hour, dayIndex: slot.day)

        return HStack(spacing: 0) {
            dayStep("chevron.left", to: slot.day - 1, hour: slot.hour)
            VStack(spacing: 1) {
                HStack(spacing: 6) {
                    if let bucket {
                        swatch(bucket.color, size: 10)
                    }
                    Text(bucket?.name ?? "Nothing tracked")
                        .font(Theme.Typography.footnoteStrong)
                        .foregroundStyle(Theme.Colors.highlighted)
                }
                Text("\(HeatmapWeekday.name(slot.day, locale: locale)), \(ClockText.hour(slot.hour, locale: locale))")
                    .font(Theme.Typography.caption)
                    .foregroundStyle(Theme.Colors.muted)
            }
            .frame(maxWidth: .infinity)
            .accessibilityElement(children: .combine)
            dayStep("chevron.right", to: slot.day + 1, hour: slot.hour)
        }
        .padding(.vertical, 2)
        .background(Theme.Colors.shell, in: .rect(cornerRadius: 10))
        .padding(.vertical, 4)
    }

    @ViewBuilder
    private func dayStep(_ symbol: String, to day: Int, hour: Int) -> some View {
        let exists = (0 ..< 7).contains(day)
        Button {
            selection = Slot(hour: hour, day: day)
        } label: {
            Image(systemName: symbol)
                .font(Theme.Typography.footnoteStrong)
                .frame(width: 44, height: 44)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .foregroundStyle(Theme.Colors.primary)
        .opacity(exists ? 1 : 0)
        .disabled(!exists)
        .accessibilityHidden(!exists)
        .accessibilityLabel(Text(exists ? HeatmapWeekday.name(day, locale: locale) : ""))
    }

    private func swatch(_ hex: String, size: CGFloat) -> some View {
        Circle()
            .fill(Color.bucket(hex))
            .strokeBorder(Color.edge(hex), lineWidth: 1)
            .frame(width: size, height: size)
    }

    private var legend: some View {
        // Wraps: a month can easily involve more buckets than fit on one line.
        FlowLayout(spacing: 10) {
            ForEach(heatmap.buckets) { bucket in
                HStack(spacing: 5) {
                    swatch(bucket.color, size: 8)
                    Text(bucket.name)
                        .font(Theme.Typography.caption)
                        .foregroundStyle(Theme.Colors.muted)
                }
            }
        }
    }

    private func description(hour: Int, day: Int?) -> String {
        let when = day.map { "\(HeatmapWeekday.name($0, locale: locale)) " } ?? ""
        return "\(when)\(ClockText.hour(hour, locale: locale)): \(heatmap.bucket(hour: hour, dayIndex: day)?.name ?? "nothing tracked")"
    }
}

/// The heatmap's columns by name. "T" is two days to a screen reader.
nonisolated enum HeatmapWeekday {
    /// `index` 0 is Sunday, as the server counts.
    static func name(_ index: Int, locale: Locale) -> String {
        calendar(locale).standaloneWeekdaySymbols[index]
    }

    /// The locale's own short form: in Chinese every name starts with the same character.
    static func initial(_ index: Int, locale: Locale) -> String {
        calendar(locale).veryShortStandaloneWeekdaySymbols[index]
    }

    private static func calendar(_ locale: Locale) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = locale
        return calendar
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
