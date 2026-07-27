//
//  DayBoundaryTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #74 acceptance: "today" follows the account timezone, and day math survives
/// midnight and DST.
@Suite("Day boundaries")
struct DayBoundaryTests {
    private let chicago = TimeZone(identifier: "America/Chicago")!
    private let tokyo = TimeZone(identifier: "Asia/Tokyo")!
    private let utc = TimeZone(identifier: "UTC")!

    /// Builds an instant from wall-clock components in a specific zone.
    private func date(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 0, _ minute: Int = 0, in zone: TimeZone) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let components = DateComponents(year: year, month: month, day: day, hour: hour, minute: minute)
        return calendar.date(from: components)!
    }

    // MARK: - Account vs device timezone

    @Test("an entry late at night belongs to the account's day, not UTC's")
    func lateNightEntryStaysOnAccountDay() {
        // 23:30 in Chicago is already the next calendar day in UTC.
        let instant = date(2026, 1, 15, 23, 30, in: chicago)

        #expect(DayBoundary(timeZone: chicago).dayKey(for: instant) == "2026-01-15")
        #expect(DayBoundary(timeZone: utc).dayKey(for: instant) == "2026-01-16")
    }

    @Test("an early-morning entry belongs to the previous day in a zone behind it")
    func earlyMorningEntry() {
        // 08:00 in Tokyo is still the previous evening in Chicago.
        let instant = date(2026, 1, 16, 8, 0, in: tokyo)

        #expect(DayBoundary(timeZone: tokyo).dayKey(for: instant) == "2026-01-16")
        #expect(DayBoundary(timeZone: chicago).dayKey(for: instant) == "2026-01-15")
    }

    @Test("a user abroad still sees the account's today")
    func todayFollowsAccountZone() {
        // 09:00 Tokyo on the 16th is 18:00 Chicago on the 15th.
        let now = date(2026, 1, 16, 9, 0, in: tokyo)
        let accountDay = DayBoundary(timeZone: chicago)

        #expect(accountDay.isToday(date(2026, 1, 15, 18, 0, in: chicago), now: now))
        #expect(accountDay.isToday(date(2026, 1, 16, 9, 0, in: chicago), now: now) == false)
    }

    // MARK: - Boundaries

    @Test("start of day is midnight and end of day is 23:59:59")
    func dayBounds() {
        let boundary = DayBoundary(timeZone: chicago)
        let noon = date(2026, 1, 15, 12, 0, in: chicago)

        #expect(boundary.startOfDay(for: noon) == date(2026, 1, 15, 0, 0, in: chicago))
        #expect(boundary.startOfNextDay(for: noon) == date(2026, 1, 16, 0, 0, in: chicago))
        // Inclusive end, matching the server's floor(endOf("day")).
        #expect(boundary.endOfDay(for: noon) == date(2026, 1, 16, 0, 0, in: chicago).addingTimeInterval(-1))
    }

    @Test("epoch bounds span exactly one second short of the next day")
    func epochBounds() {
        let boundary = DayBoundary(timeZone: chicago)
        let bounds = boundary.epochSecondBounds(for: date(2026, 1, 15, 12, 0, in: chicago))

        #expect(bounds.end - bounds.start == 86399)
    }

    @Test("the last second before midnight is still today")
    func lastSecondOfDay() {
        let boundary = DayBoundary(timeZone: chicago)
        let midnight = date(2026, 1, 16, 0, 0, in: chicago)
        let lastSecond = midnight.addingTimeInterval(-1)

        #expect(boundary.dayKey(for: lastSecond) == "2026-01-15")
        #expect(boundary.dayKey(for: midnight) == "2026-01-16")
        #expect(boundary.isSameDay(lastSecond, midnight) == false)
    }

    // MARK: - DST

    @Test("a spring-forward day is 23 hours long")
    func springForwardDay() {
        let boundary = DayBoundary(timeZone: chicago)
        // US DST begins 2026-03-08; 02:00 jumps to 03:00.
        let noon = date(2026, 3, 8, 12, 0, in: chicago)

        let start = boundary.startOfDay(for: noon)
        let next = boundary.startOfNextDay(for: noon)

        #expect(next.timeIntervalSince(start) == 23 * 3600)
        #expect(boundary.dayKey(for: noon) == "2026-03-08")
    }

    @Test("a fall-back day is 25 hours long")
    func fallBackDay() {
        let boundary = DayBoundary(timeZone: chicago)
        // US DST ends 2026-11-01; 02:00 repeats.
        let noon = date(2026, 11, 1, 12, 0, in: chicago)

        let start = boundary.startOfDay(for: noon)
        let next = boundary.startOfNextDay(for: noon)

        #expect(next.timeIntervalSince(start) == 25 * 3600)
    }

    @Test("both repeated 01:30 instants on a fall-back day land on that day")
    func ambiguousHour() {
        let boundary = DayBoundary(timeZone: chicago)
        let firstPass = date(2026, 11, 1, 1, 30, in: chicago)
        // The same wall clock an hour later, after the clocks went back.
        let secondPass = firstPass.addingTimeInterval(3600)

        #expect(boundary.dayKey(for: firstPass) == "2026-11-01")
        #expect(boundary.dayKey(for: secondPass) == "2026-11-01")
    }

    @Test("day length is always 23, 24, or 25 hours across a DST year")
    func everyDayHasSaneLength() {
        let boundary = DayBoundary(timeZone: chicago)
        var cursor = date(2026, 1, 1, 12, 0, in: chicago)
        var shortDays = 0
        var longDays = 0

        for _ in 0 ..< 365 {
            let length = boundary.startOfNextDay(for: cursor).timeIntervalSince(boundary.startOfDay(for: cursor))
            #expect([23 * 3600, 24 * 3600, 25 * 3600].contains(length))

            if length == 23 * 3600 {
                shortDays += 1
            }
            if length == 25 * 3600 {
                longDays += 1
            }

            cursor = boundary.startOfNextDay(for: cursor).addingTimeInterval(12 * 3600)
        }

        #expect(shortDays == 1)
        #expect(longDays == 1)
    }

    @Test("a zone where midnight doesn't exist still yields a valid day start")
    func zoneWithoutMidnight() throws {
        // Santiago springs forward at 24:00, so 00:00 never occurs that day.
        let santiago = try #require(TimeZone(identifier: "America/Santiago"))
        let boundary = DayBoundary(timeZone: santiago)
        let noon = date(2026, 9, 6, 12, 0, in: santiago)

        let start = boundary.startOfDay(for: noon)

        // Whatever the first valid instant is, it must be on the right day and
        // not after the reference time.
        #expect(start <= noon)
        #expect(boundary.dayKey(for: start) == "2026-09-06")
    }

    // MARK: - Offsets

    @Test("day offsets count calendar days, not 24-hour blocks")
    func dayOffsets() {
        let boundary = DayBoundary(timeZone: chicago)
        let start = date(2026, 3, 7, 12, 0, in: chicago)

        // Spans the 23-hour spring-forward day.
        #expect(boundary.dayOffset(from: start, to: date(2026, 3, 9, 12, 0, in: chicago)) == 2)
        #expect(boundary.dayOffset(from: start, to: date(2026, 3, 6, 12, 0, in: chicago)) == -1)
    }
}
