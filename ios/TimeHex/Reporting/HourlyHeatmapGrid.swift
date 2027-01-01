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
    /// The hour that was tapped. A phone has no hover, so its bucket is named in
    /// a line under the row, with full-size buttons to the hours and days beside it.
    @State private var selection: Slot?
    /// The row that line is under. It stays put while the buttons are used, so
    /// they don't move away from the finger.
    @State private var detailHour: Int?
    @ScaledMetric(relativeTo: .caption) private var rowHeight: CGFloat = 24

    private struct Slot: Hashable {
        var hour: Int
        /// Nil is the whole week.
        var day: Int?
    }

    private func select(_ slot: Slot?) {
        selection = slot
        detailHour = slot?.hour
    }

    private func bucket(_ slot: Slot) -> HeatmapBucket? {
        heatmap.bucket(hour: slot.hour, dayIndex: slot.day)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Toggle("Split by day", isOn: $splitByDay)
                .font(Theme.Typography.subheadline)
                .onChange(of: splitByDay) { _, _ in select(nil) }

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
                    ForEach(0 ..< 7, id: \.self) { column in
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
                        ForEach(0 ..< 7, id: \.self) { cell(Slot(hour: hour, day: $0)) }
                    } else {
                        cell(Slot(hour: hour))
                    }
                }
                if let selection, detailHour == hour {
                    detail(of: selection)
                }
            }
        }
    }

    private func hourGutter(_ label: Text) -> some View {
        HourGutter(label: label)
            // Past this size the hours would leave the cells no width. The line
            // under a tapped row has the hour in full size.
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }

    private func cell(_ slot: Slot) -> some View {
        let isSelected = selection == slot

        return Button {
            select(isSelected ? nil : slot)
        } label: {
            fill(bucket(slot))
                .overlay(alignment: .leading) { name(in: slot) }
                .overlay {
                    if isSelected {
                        RoundedRectangle(cornerRadius: 4).strokeBorder(Theme.Colors.highlighted, lineWidth: 2)
                    }
                }
                .frame(height: rowHeight)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(spoken(slot)))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    /// The whole week's hour has room for the bucket's name, written once for a
    /// run of hours it holds.
    @ViewBuilder
    private func name(in slot: Slot) -> some View {
        if slot.day == nil, let bucket = bucket(slot), slot.hour == 0 || heatmap.bucket(hour: slot.hour - 1) != bucket {
            Text(bucket.name)
                .font(Theme.Typography.captionStrong)
                .foregroundStyle(Color.inkOn(bucket.color))
                .lineLimit(1)
                .padding(.horizontal, 8)
        }
    }

    private func fill(_ bucket: HeatmapBucket?) -> some View {
        RoundedRectangle(cornerRadius: 4)
            .fill(bucket.map { Color.bucket($0.color) } ?? Theme.Colors.inset.opacity(0.5))
            // White on a white panel needs an edge; for most colors it is the color itself.
            .strokeBorder(bucket.map { Color.edge($0.color) } ?? .clear, lineWidth: 1)
            .padding(1)
    }

    /// What the tapped hour holds. A cell is as small as a seventh of the width
    /// makes it, so the buttons here reach every other one at full size.
    private func detail(of slot: Slot) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                if let bucket = bucket(slot) {
                    swatch(bucket.color, size: 10)
                }
                Text(bucket(slot)?.name ?? "Nothing tracked")
                    .font(Theme.Typography.footnoteStrong)
                    .foregroundStyle(Theme.Colors.highlighted)
            }
            .padding(.top, 10)
            .padding(.horizontal, 12)
            .accessibilityElement(children: .combine)
            .accessibilityLabel(Text(spoken(slot)))

            ViewThatFits(in: .horizontal) {
                HStack(spacing: 0) { steppers(slot) }
                VStack(spacing: 0) { steppers(slot) }
            }
        }
        .frame(maxWidth: .infinity)
        .background(Theme.Colors.shell, in: .rect(cornerRadius: 10))
        .padding(.vertical, 4)
    }

    @ViewBuilder
    private func steppers(_ slot: Slot) -> some View {
        if let day = slot.day {
            stepper(
                HeatmapWeekday.name(day, locale: locale),
                previous: day > 0 ? Slot(hour: slot.hour, day: day - 1) : nil,
                next: day < 6 ? Slot(hour: slot.hour, day: day + 1) : nil
            )
        }
        stepper(
            ClockText.hour(slot.hour, locale: locale),
            previous: slot.hour > 0 ? Slot(hour: slot.hour - 1, day: slot.day) : nil,
            next: slot.hour < 23 ? Slot(hour: slot.hour + 1, day: slot.day) : nil
        )
    }

    private func stepper(_ title: String, previous: Slot?, next: Slot?) -> some View {
        HStack(spacing: 0) {
            step("chevron.backward", to: previous)
            Text(title)
                .font(Theme.Typography.caption)
                .foregroundStyle(Theme.Colors.muted)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .accessibilityHidden(true)
            step("chevron.forward", to: next)
        }
    }

    private func step(_ symbol: String, to slot: Slot?) -> some View {
        Button {
            selection = slot
            guard let slot else { return }
            // VoiceOver stays on the button, which only says where it goes next.
            AccessibilityNotification.Announcement(spoken(slot)).post()
        } label: {
            Image(systemName: symbol)
                .font(Theme.Typography.footnoteStrong)
                .frame(width: 44, height: 44)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .foregroundStyle(Theme.Colors.primary)
        .opacity(slot == nil ? 0 : 1)
        .disabled(slot == nil)
        .accessibilityHidden(slot == nil)
        .accessibilityLabel(Text(slot.map(when) ?? ""))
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

    private func spoken(_ slot: Slot) -> String {
        "\(when(slot)): \(bucket(slot)?.name ?? "nothing tracked")"
    }

    private func when(_ slot: Slot) -> String {
        let hour = ClockText.hour(slot.hour, locale: locale)
        return slot.day.map { "\(HeatmapWeekday.name($0, locale: locale)) \(hour)" } ?? hour
    }
}

/// The hours beside the chart, in a column as wide as their text size needs.
private struct HourGutter: View {
    let label: Text
    @ScaledMetric(relativeTo: .caption) private var width: CGFloat = 42

    var body: some View {
        label
            .font(Theme.Typography.caption)
            .foregroundStyle(Theme.Colors.muted)
            .lineLimit(1)
            .minimumScaleFactor(0.65)
            .frame(width: width, alignment: .trailing)
            .padding(.trailing, 6)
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
