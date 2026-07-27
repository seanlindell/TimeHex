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

    func isSameDay(_ lhs: Date, _ rhs: Date) -> Bool {
        calendar.isDate(lhs, inSameDayAs: rhs)
    }

    func isToday(_ date: Date, now: Date = Date()) -> Bool {
        isSameDay(date, now)
    }

    /// Number of days `date` sits before/after today, in account-local days.
    func dayOffset(from date: Date, to other: Date) -> Int {
        let from = startOfDay(for: date)
        let to = startOfDay(for: other)
        return calendar.dateComponents([.day], from: from, to: to).day ?? 0
    }
}
