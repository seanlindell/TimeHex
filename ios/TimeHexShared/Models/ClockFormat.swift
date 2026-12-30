//
//  ClockFormat.swift
//  TimeHex
//

import Foundation

/// The clock an account writes times of day with: its own choice, or the
/// device's (#356).
///
/// Mirrors `CLOCK_FORMAT_VALUES` in `shared/utils/clockFormat.ts`. Durations
/// and running timers don't follow it.
nonisolated enum ClockFormat: String, Decodable, CaseIterable, Sendable {
    /// The device's own 12/24-hour preference.
    case automatic
    case twelveHour = "12_hour"
    case twentyFourHour = "24_hour"

    /// The website's wording (`CLOCK_FORMAT_OPTIONS`).
    var label: String {
        switch self {
        case .automatic: "Automatic"
        case .twelveHour: "12-hour (3:05 PM)"
        case .twentyFourHour: "24-hour (15:05)"
        }
    }

    /// Where the last known choice is kept: in the App Group, because an error
    /// can be worded in the widget extension too.
    static let cacheKey = "timehex.clockFormat"

    /// Never throws, so a value this version doesn't know can't take the rest
    /// of the account's settings down with it.
    init(from decoder: any Decoder) throws {
        let raw = try? decoder.singleValueContainer().decode(String.self)
        self = raw.flatMap(ClockFormat.init(rawValue:)) ?? .automatic
    }

    /// The signed-in account's last known choice. Automatic when nobody is
    /// signed in, since signing out clears it.
    static func cached(in defaults: UserDefaults = AppGroup.defaults) -> ClockFormat {
        defaults.string(forKey: cacheKey).flatMap(ClockFormat.init(rawValue:)) ?? .automatic
    }

    /// `device` with the chosen clock put in. Everything else about it stays:
    /// the language, the region and the first day of the week.
    func locale(from device: Locale = .autoupdatingCurrent) -> Locale {
        let hourCycle: Locale.HourCycle
        switch self {
        case .automatic: return device
        case .twelveHour: hourCycle = .oneToTwelve
        case .twentyFourHour: hourCycle = .zeroToTwentyThree
        }
        var components = Locale.Components(locale: device)
        components.hourCycle = hourCycle
        // A preference of the device rather than part of its identifier, so
        // the components don't carry it over by themselves.
        components.firstDayOfWeek = device.firstDayOfWeek
        return Locale(components: components)
    }
}
