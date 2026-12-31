//
//  WatchDayStore.swift
//  TimeHex
//

import Foundation
import Observation

/// One day on the watch: how its goals stand, and what was tracked.
struct WatchDayReport: Equatable {
    /// 0–100, but it can fall outside. Nil on a day without goals.
    let percentage: Double?
    let goals: [TrackingSnapshot.Goal]
    let entries: [Entry]
}

/// The watch's day screen, which can walk back from today.
///
/// Days are the account's, not the watch's: "today" is the day it is in the
/// account's timezone, which is cached so that a launch without a connection
/// asks for the right one.
@MainActor
@Observable
final class WatchDayStore {
    private static let timeZoneKey = "timehex.watch.accountTimezone"

    private(set) var timeZone: TimeZone
    private(set) var clockFormat: ClockFormat
    /// Why the last read failed. Cleared by the next one that works.
    private(set) var loadError: APIError?
    /// The chosen day (`yyyy-MM-dd`), or nil for today, so that a screen left
    /// on today moves on at midnight.
    private var chosenDay: String?
    /// The days read so far, so that stepping back to one shows it at once.
    private var reports: [String: WatchDayReport] = [:]
    /// Today as of the last read, so that `report` changes with the day.
    private var today: String

    @ObservationIgnored private let client: APIClient
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var knowsTimeZone: Bool

    init(client: APIClient, defaults: UserDefaults = AppGroup.defaults, now: @escaping () -> Date = { Date() }) {
        self.client = client
        self.defaults = defaults
        self.now = now
        let cached = defaults.string(forKey: Self.timeZoneKey).flatMap(TimeZone.init(identifier:))
        let timeZone = cached ?? .current
        self.timeZone = timeZone
        knowsTimeZone = cached != nil
        clockFormat = ClockFormat.cached(in: defaults)
        today = DayBoundary(timeZone: timeZone).dayKey(for: now())
    }

    static func clearCache(in defaults: UserDefaults) {
        defaults.removeObject(forKey: timeZoneKey)
        defaults.removeObject(forKey: ClockFormat.cacheKey)
    }

    // MARK: - The day on screen

    private var boundary: DayBoundary {
        DayBoundary(timeZone: timeZone)
    }

    var dayKey: String {
        chosenDay ?? today
    }

    var isToday: Bool {
        dayKey == today
    }

    /// Nil until the day has been read.
    var report: WatchDayReport? {
        reports[dayKey]
    }

    /// "Today", "Yesterday" or "Mon, Dec 28".
    func title(locale: Locale) -> String {
        if isToday {
            return "Today"
        }
        if dayKey == boundary.key(today, shiftedBy: -1) {
            return "Yesterday"
        }
        guard let date = boundary.date(fromKey: dayKey) else { return dayKey }
        let style = Date.FormatStyle(locale: locale).weekday(.abbreviated).month(.abbreviated).day()
        return date.formatted(boundary.accountStyle(style))
    }

    /// Moves the screen by whole days, never past today. The caller loads.
    func step(by days: Int) {
        guard let target = boundary.key(dayKey, shiftedBy: days) else { return }
        // The keys are zero-padded, so they sort as dates do.
        chosenDay = target < today ? target : nil
        loadError = nil
    }

    func showToday() {
        chosenDay = nil
        loadError = nil
    }

    // MARK: - Loading

    func load() async {
        generation += 1
        let read = generation
        // Without the timezone there is no telling which day to ask for.
        let needsTimeZone = !knowsTimeZone
        if needsTimeZone {
            await refreshSettings()
        }
        async let settings: Void = needsTimeZone ? () : refreshSettings()

        moveToday()
        let day = dayKey
        do {
            let loaded = try await fetch(day, isToday: isToday)
            if read == generation {
                reports[day] = loaded
                loadError = nil
            }
        } catch is CancellationError {
            // The screen went away or moved to another day.
        } catch {
            if read == generation {
                loadError = error as? APIError ?? .transport(code: .unknown)
            }
        }

        await settings
        moveToday()
        // The account moved to another timezone, or midnight passed meanwhile.
        if read == generation, dayKey != day, !Task.isCancelled {
            await load()
        }
    }

    private func moveToday() {
        today = boundary.dayKey(for: now())
        if let chosenDay, chosenDay >= today {
            self.chosenDay = nil
        }
    }

    private func fetch(_ day: String, isToday: Bool) async throws -> WatchDayReport {
        async let compositeRequest = client.dayComposite(day: day)
        async let entriesRequest = client.entries(onDay: day)
        // Today's goals count the running timer, as on the iPhone's Goals tab;
        // the day's report only counts what has been saved.
        async let progressRequest = isToday ? client.goalProgress() : nil

        let (composite, entries, progress) = try await (compositeRequest, entriesRequest, progressRequest)
        let goals = progress.map { $0.map(TrackingSnapshot.Goal.init) }
            ?? composite?.goalStatuses.map(TrackingSnapshot.Goal.init)
            ?? []
        return WatchDayReport(percentage: goals.isEmpty ? nil : composite?.dayPercentage, goals: goals, entries: entries)
    }

    /// The account's timezone and clock. A failed read keeps the last ones.
    private func refreshSettings() async {
        async let zoneRequest = try? client.userTimezone()
        async let settingsRequest = try? client.settings()

        if let name = await zoneRequest?.timezoneName, let zone = TimeZone(identifier: name) {
            timeZone = zone
            knowsTimeZone = true
            defaults.set(name, forKey: Self.timeZoneKey)
        }
        if let settings = await settingsRequest {
            clockFormat = settings.clockFormat ?? .automatic
            defaults.set(clockFormat.rawValue, forKey: ClockFormat.cacheKey)
        }
    }
}
