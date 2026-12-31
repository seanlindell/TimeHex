//
//  ClockText.swift
//  TimeHex
//

import SwiftUI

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
