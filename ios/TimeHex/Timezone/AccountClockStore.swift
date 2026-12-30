//
//  AccountClockStore.swift
//  TimeHex
//

import Foundation
import Observation
import SwiftUI

/// Source of truth for the clock the signed-in account shows times with, and
/// for which day it counts an entry that crosses midnight towards.
///
/// Cached, like the account's timezone, so a cold launch or an offline one
/// already draws times the way the account asked for.
@MainActor
@Observable
final class AccountClockStore {
    private static let entryFillTypeKey = "timehex.entryFillType"

    private(set) var format: ClockFormat
    /// The account's "Entry Day Ownership"; the server's default until read.
    private(set) var entryFillType: UserSettings.EntryFillType

    @ObservationIgnored private let defaults: UserDefaults
    /// Numbers the reads, so one that is overtaken by a later read can't put
    /// back an older answer.
    @ObservationIgnored private var lastStarted = 0
    @ObservationIgnored private var lastApplied = 0

    init(defaults: UserDefaults = AppGroup.defaults) {
        self.defaults = defaults
        format = ClockFormat.cached(in: defaults)
        entryFillType = defaults.string(forKey: Self.entryFillTypeKey)
            .flatMap(UserSettings.EntryFillType.init(rawValue:)) ?? .endTime
    }

    /// Re-reads the account's settings and takes the clock and the day
    /// ownership from them. Returns them for a caller that needs the rest, or
    /// nil when the read failed, in which case the last known ones stay.
    @discardableResult
    func refresh(using client: APIClient) async -> UserSettings? {
        lastStarted += 1
        let read = lastStarted
        guard let settings = try? await client.settings() else { return nil }

        if read > lastApplied {
            lastApplied = read
            format = settings.clockFormat
            defaults.set(settings.clockFormat.rawValue, forKey: ClockFormat.cacheKey)
            entryFillType = settings.entryFillType
            defaults.set(settings.entryFillType.rawValue, forKey: Self.entryFillTypeKey)
        }
        return settings
    }

    /// Called at sign-out, so the next account on this device doesn't inherit
    /// this one's settings — not even from a read still on its way.
    func clear() {
        lastApplied = lastStarted
        format = .automatic
        defaults.removeObject(forKey: ClockFormat.cacheKey)
        entryFillType = .endTime
        defaults.removeObject(forKey: Self.entryFillTypeKey)
    }
}

/// Times of day as text. The locale carries the clock: pass the one from the
/// view's environment, where `accountClock(_:)` put the account's choice.
nonisolated enum ClockText {
    /// `3:05 PM` or `15:05`, in `timeZone`.
    static func time(_ date: Date, timeZone: TimeZone, locale: Locale) -> String {
        // `.timeZone` must be set on the style; the `.timeZone()` *builder*
        // method appends a zone abbreviation instead of changing the zone.
        var style = Date.FormatStyle(date: .omitted, time: .shortened, locale: locale)
        style.timeZone = timeZone
        return date.formatted(style)
    }

    /// A whole hour of the day (0–23) for a narrow label: `3 PM` or `15`.
    static func hour(_ hour: Int, locale: Locale) -> String {
        var style = Date.FormatStyle(locale: locale).hour()
        style.timeZone = .gmt
        return Date(timeIntervalSince1970: Double(hour * 3600)).formatted(style)
    }
}

extension View {
    /// Makes every time of day below this view follow the account's clock.
    ///
    /// Through the locale because that is what a `DatePicker` takes its clock
    /// from, so pickers need nothing of their own, open or not. `device` is the
    /// device's locale, whose clock is the one used under Automatic.
    func accountClock(_ format: ClockFormat, device: Locale) -> some View {
        environment(\.locale, format.locale(from: device))
    }
}
