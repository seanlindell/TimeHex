//
//  DayBoundary.swift
//  TimeHex
//

import Foundation

/// Day-boundary math in a specific timezone.
///
/// Every "today" in TimeHex is anchored to the **account** timezone, never the
/// device's — a user in Tokyo reviewing an account set to `America/Chicago`
/// must see Chicago's today, because that is the day the server aggregated.
/// Nothing here should ever be called with `TimeZone.current` unless the caller
/// specifically wants device-local behavior.
///
/// Mirrors the server's Luxon usage (`startOf("day")` / `endOf("day")` in
/// `DayRecordService` and `EntryService`), including its inclusive end bound.
nonisolated struct DayBoundary: Equatable, Sendable {
    let timeZone: TimeZone

    func accountStyle(_ style: Date.FormatStyle) -> Date.FormatStyle {
        var style = style
        style.calendar = calendar
        style.timeZone = timeZone
        return style
    }

    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar
    }

    /// First instant of the day containing `date`.
    ///
    /// `Calendar.startOfDay` is DST-correct: in zones that skip midnight on a
    /// spring-forward day (e.g. `America/Santiago`), it returns 01:00 rather
    /// than a nonexistent 00:00.
    func startOfDay(for date: Date) -> Date {
        calendar.startOfDay(for: date)
    }

    /// First instant of the following day. Exclusive upper bound — prefer this
    /// over `endOfDay` for range comparisons.
    func startOfNextDay(for date: Date) -> Date {
        if let interval = calendar.dateInterval(of: .day, for: date) {
            return interval.end
        }
        let start = startOfDay(for: date)
        // Adding a calendar day rather than 86,400 seconds keeps 23- and
        // 25-hour DST days correct.
        return calendar.date(byAdding: .day, value: 1, to: start) ?? start.addingTimeInterval(86400)
    }

    /// Last whole second of the day, matching the server's
    /// `floor(endOf("day").toSeconds())` — i.e. 23:59:59, inclusive.
    func endOfDay(for date: Date) -> Date {
        startOfNextDay(for: date).addingTimeInterval(-1)
    }

    /// Inclusive epoch-second bounds, the form the API's day-scoped queries take.
    func epochSecondBounds(for date: Date) -> (start: Int, end: Int) {
        (Epoch.seconds(from: startOfDay(for: date)), Epoch.seconds(from: endOfDay(for: date)))
    }

    /// `yyyy-MM-dd` in the account timezone — the key the `record/*` and
    /// `composite/*` endpoints take.
    ///
    /// Built from calendar components rather than a `DateFormatter`: the
    /// formatter would have to be either allocated per call or shared and
    /// mutated (it's a class, and stamping `timeZone` on a shared instance is a
    /// data race). Components also can't be perturbed by locale.
    func dayKey(for date: Date) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    /// Parses a `yyyy-MM-dd` key back into the first instant of that day.
    ///
    /// The inverse of `dayKey(for:)`, and built from components for the same
    /// reasons. Returns nil for a key that isn't three numeric parts or doesn't
    /// name a real date.
    func date(fromKey key: String) -> Date? {
        let parts = key.split(separator: "-", omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 3,
              let year = Int(parts[0]), let month = Int(parts[1]), let day = Int(parts[2])
        else {
            return nil
        }

        var components = DateComponents()
        components.year = year
        components.month = month
        components.day = day
        // Midday, not midnight: on a spring-forward day midnight may not exist
        // in this zone, and `startOfDay` then walks it to the real first instant.
        components.hour = 12

        guard let noon = calendar.date(from: components),
              // Rejects a rolled-over date like 2026-02-31 → 2026-03-03.
              calendar.component(.month, from: noon) == month,
              calendar.component(.day, from: noon) == day
        else {
            return nil
        }
        return startOfDay(for: noon)
    }

    /// The key `days` days away from `key`, or nil when `key` is unparseable.
    func key(_ key: String, shiftedBy days: Int) -> String? {
        guard let date = date(fromKey: key),
              let shifted = calendar.date(byAdding: .day, value: days, to: date)
        else {
            return nil
        }
        return dayKey(for: shifted)
    }

    /// Every day the month containing `date` occupies in a Sunday-first grid,
    /// padded out with the neighbouring months' days to whole weeks.
    ///
    /// Matches the web calendar's shape, which always starts on the Sunday on
    /// or before the 1st and runs whole weeks.
    func monthGridDays(containing date: Date) -> [Date] {
        let firstOfMonth = startOfMonth(for: date)
        // `weekday` is 1-based from Sunday, so this is the offset back to it.
        let leading = calendar.component(.weekday, from: firstOfMonth) - 1
        guard let gridStart = calendar.date(byAdding: .day, value: -leading, to: firstOfMonth) else { return [] }

        let daysInMonth = calendar.range(of: .day, in: .month, for: firstOfMonth)?.count ?? 31
        let cellCount = Int((Double(daysInMonth + leading) / 7).rounded(.up)) * 7

        return (0 ..< cellCount).compactMap {
            calendar.date(byAdding: .day, value: $0, to: gridStart)
        }
    }

    /// First instant of the month containing `date`.
    func startOfMonth(for date: Date) -> Date {
        let parts = calendar.dateComponents([.year, .month], from: date)
        return calendar.date(from: parts).map(startOfDay(for:)) ?? startOfDay(for: date)
    }

    /// The month `months` months away from the one containing `date`.
    func month(containing date: Date, shiftedBy months: Int) -> Date {
        calendar.date(byAdding: .month, value: months, to: startOfMonth(for: date)) ?? date
    }

    func isSameMonth(_ lhs: Date, _ rhs: Date) -> Bool {
        calendar.isDate(lhs, equalTo: rhs, toGranularity: .month)
    }

    func isSameDay(_ lhs: Date, _ rhs: Date) -> Bool {
        calendar.isDate(lhs, inSameDayAs: rhs)
    }

    func isToday(_ date: Date, now: Date = Date()) -> Bool {
        isSameDay(date, now)
    }

    /// Compare local dates, even when the account moved between the two instants.
    func dayOffset(from date: Date, to other: Date, endZone: TimeZone? = nil) -> Int {
        let fields: Set<Calendar.Component> = [.year, .month, .day]
        let from = calendar.dateComponents(fields, from: date)
        let end = DayBoundary(timeZone: endZone ?? timeZone)
        let to = end.calendar.dateComponents(fields, from: other)
        return calendar.dateComponents([.day], from: from, to: to).day ?? 0
    }
}
