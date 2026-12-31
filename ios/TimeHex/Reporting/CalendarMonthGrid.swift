//
//  CalendarMonthGrid.swift
//  TimeHex
//

import SwiftUI

/// A month of days, each a small hexagon that fills as the day's score does.
///
/// It is the same mark the day screen shows large, so a month reads as a sheet
/// of finished and unfinished days. The day's number sits inside it and the
/// exact score under it: the color never carries the meaning alone.
struct CalendarMonthGrid: View {
    let days: [Date]
    let month: Date
    let boundary: DayBoundary
    let record: (Date) -> DayRecord?
    let isLoading: Bool
    let onSelect: (Date) -> Void

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 0), count: 7)
    @Environment(\.locale) private var locale
    @State private var width: CGFloat = 0

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 0) {
                ForEach(0 ..< 7, id: \.self) { column in
                    Text(HeatmapWeekday.initial(column, locale: locale))
                        .font(Theme.Typography.captionStrong)
                        .foregroundStyle(Theme.Colors.muted)
                        .frame(maxWidth: .infinity)
                }
            }
            // Each day says its own.
            .accessibilityHidden(true)

            // No gaps: what separates two days is inside their cells, so a tap
            // always lands on the nearest one.
            LazyVGrid(columns: columns, spacing: 0) {
                ForEach(days, id: \.timeIntervalSince1970) { day in
                    Button {
                        onSelect(day)
                    } label: {
                        CalendarDayCell(
                            day: day,
                            record: record(day),
                            boundary: boundary,
                            isInMonth: boundary.isSameMonth(day, month),
                            isToday: boundary.isToday(day),
                            isLoading: isLoading,
                            width: width / 7
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
        // Seven columns leave a cell some 45 points: past this size the
        // numbers would be cut off instead of larger.
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }
}

/// One day in the month grid.
struct CalendarDayCell: View {
    let day: Date
    let record: DayRecord?
    let boundary: DayBoundary
    let isInMonth: Bool
    let isToday: Bool
    var isLoading = false
    /// How much of the month's width the day has; 0 until it is measured.
    var width: CGFloat = 0

    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    private var percentage: Double? {
        record?.totalPercentage
    }

    /// Taken from the day key rather than a `Calendar` of its own, so the
    /// number shown is the account timezone's day, not the device's.
    private var dayNumber: String {
        String(boundary.dayKey(for: day).suffix(2)).trimmingPrefixZero
    }

    private var hexagonWidth: CGFloat {
        let full: CGFloat = horizontalSizeClass == .regular ? 58 : 42
        return width > 0 ? min(full, width - 3) : full
    }

    var body: some View {
        VStack(spacing: 3) {
            HexScore(
                percentage: percentage,
                width: hexagonWidth,
                lineWidth: horizontalSizeClass == .regular ? 5 : 4
            ) {
                Text(dayNumber)
                    .font(isToday ? Theme.Typography.footnoteStrong : Theme.Typography.footnote)
                    .foregroundStyle(numberColor)
                    .lineLimit(1)
                    .minimumScaleFactor(0.65)
                    .frame(width: 25, height: 25)
            }

            // Every cell keeps the same height whether or not it has a
            // percentage, so the grid doesn't jump as a month loads.
            Text(percentage.map(ScoreText.short) ?? (isLoading ? "…" : " "))
                .font(Theme.Typography.caption.monospacedDigit())
                .foregroundStyle(Theme.Colors.muted)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .padding(.vertical, 5)
        .frame(maxWidth: .infinity)
        // The days around the month can be opened too, so they are set back by
        // their ground and not faded out.
        .background(isInMonth ? .clear : Theme.Colors.shell, in: cellShape)
        // Around the day and not on its hexagon, whose outline is the score.
        .overlay {
            if isToday {
                cellShape.strokeBorder(Theme.Colors.primary, lineWidth: 2)
            }
        }
        .contentShape(.rect)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(accessibilityLabel))
        .accessibilityAddTraits(.isButton)
    }

    private var cellShape: some InsettableShape {
        RoundedRectangle(cornerRadius: 10).inset(by: 1)
    }

    private var numberColor: Color {
        if isToday {
            return Theme.Colors.primary
        }
        return isInMonth ? Theme.Colors.highlighted : Theme.Colors.muted
    }

    private var accessibilityLabel: String {
        let style = boundary.accountStyle(Date.FormatStyle(date: .abbreviated, time: .omitted))
        let date = day.formatted(style)

        guard let percentage else {
            return isToday ? "\(date), today, no goal data" : "\(date), no goal data"
        }
        let completion = "goal completion \(CompletionGradient.text(percentage))"
        return isToday ? "\(date), today, \(completion)" : "\(date), \(completion)"
    }
}

private extension String {
    /// "05" → "5". The key is zero-padded; the calendar isn't.
    var trimmingPrefixZero: String {
        count > 1 && hasPrefix("0") ? String(dropFirst()) : self
    }
}
