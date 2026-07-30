//
//  CalendarMonthGrid.swift
//  TimeHex
//

import SwiftUI

/// A month of days, each tinted by its goal-completion percentage.
///
/// The colour is the whole point of the screen, so it fills the cell rather
/// than tinting the number: the web can afford coloured text on a large grid,
/// but at phone size a filled cell is the only version that reads as a heat
/// map. The percentage itself is printed inside for anyone who needs the exact
/// figure — and because colour alone shouldn't carry the meaning.
struct CalendarMonthGrid: View {
    let days: [Date]
    let month: Date
    let boundary: DayBoundary
    let record: (Date) -> DayRecord?
    let isLoading: Bool
    let onSelect: (Date) -> Void

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 4), count: 7)
    private static let weekdayInitials = ["S", "M", "T", "W", "T", "F", "S"]

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 4) {
                ForEach(Array(Self.weekdayInitials.enumerated()), id: \.offset) { _, initial in
                    Text(initial)
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(Theme.Colors.tertiaryLabel)
                        .frame(maxWidth: .infinity)
                }
            }

            LazyVGrid(columns: columns, spacing: 4) {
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
                            isLoading: isLoading
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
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

    private var percentage: Double? {
        record?.totalPercentage
    }

    /// Taken from the day key rather than a `Calendar` of its own, so the
    /// number shown is the account timezone's day, not the device's.
    private var dayNumber: String {
        String(boundary.dayKey(for: day).suffix(2)).trimmingPrefixZero
    }

    var body: some View {
        VStack(spacing: 2) {
            Text(dayNumber)
                .font(.caption.weight(isToday ? .bold : .regular))
                .foregroundStyle(numberColor)

            if let percentage {
                Text("\(Int(percentage.rounded()))")
                    .font(.system(size: 10, weight: .semibold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(percentageColor)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            } else if isLoading {
                Text("·")
                    .font(.system(size: 10))
                    .foregroundStyle(Theme.Colors.tertiaryLabel)
            } else {
                // Keeps every cell the same height whether or not it has a
                // percentage, so the grid doesn't jump as a month loads.
                Text(" ")
                    .font(.system(size: 10))
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(fill, in: RoundedRectangle(cornerRadius: 8))
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .strokeBorder(isToday ? Theme.Colors.primary : .clear, lineWidth: 2)
        )
        .opacity(isInMonth ? 1 : 0.35)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(accessibilityLabel))
        .accessibilityAddTraits(.isButton)
    }

    private var fill: Color {
        guard let percentage else { return Theme.Colors.elevated }
        return CompletionGradient.color(for: percentage).opacity(0.85)
    }

    /// The gradient runs through yellow, so a fixed foreground would vanish on
    /// some cells. Dark text on a filled cell, normal label on an empty one.
    private var numberColor: Color {
        percentage == nil ? Theme.Colors.label : .black
    }

    private var percentageColor: Color {
        percentage == nil ? Theme.Colors.tertiaryLabel : .black.opacity(0.75)
    }

    private var accessibilityLabel: String {
        var style = Date.FormatStyle(date: .abbreviated, time: .omitted)
        style.timeZone = boundary.timeZone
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
