//
//  EntryTimeRange.swift
//  TimeHex
//

import Foundation

/// Marks a time range whose two ends fall on different days.
///
/// Clock times alone make an overnight entry look like a data error — a block
/// running 5:45 PM to 12:30 PM the next day reads as ending before it started.
/// That is not an edge case: under the `end_time` split setting an entry is
/// filed under the day it *ended*, so today's list routinely opens with one
/// that began yesterday.
nonisolated enum DayOffsetMarker {
    /// `+1` for the following day, `-1` for the previous one, nothing for a
    /// range that stays inside one day. Signed rather than a bare "+1" badge so
    /// a backwards range (an entry edited to end before it started) is visible
    /// instead of silently looking normal.
    static func text(offset: Int) -> String? {
        guard offset != 0 else { return nil }
        return offset > 0 ? "+\(offset)" : "\(offset)"
    }

    static func appended(to range: String, offset: Int) -> String {
        guard let marker = text(offset: offset) else { return range }
        return "\(range) \(marker)"
    }

    /// The same thing in words — "+1" is compact on screen but opaque read out.
    static func spoken(_ range: String, offset: Int) -> String {
        switch offset {
        case 0: range
        case 1: "\(range), next day"
        case -1: "\(range), previous day"
        case let offset where offset > 1: "\(range), \(offset) days later"
        default: "\(range), \(-offset) days earlier"
        }
    }
}

/// Each end uses the account zone at that instant. Older servers omit the zones.
nonisolated struct EntryTimeRange {
    let clockRange: String
    let dayOffset: Int

    init(entry: Entry, accountZone: TimeZone, locale: Locale) {
        let startZone = entry.ownedStartZone.flatMap(TimeZone.init(identifier:)) ?? accountZone
        let endZone = entry.ownedEndZone.flatMap(TimeZone.init(identifier:)) ?? accountZone
        let start = ClockText.time(entry.ownedStartDate, timeZone: startZone, locale: locale)
        let end = ClockText.time(entry.ownedEndDate, timeZone: endZone, locale: locale)
        clockRange = "\(start) – \(end)"
        dayOffset = DayBoundary(timeZone: startZone).dayOffset(
            from: entry.ownedStartDate, to: entry.ownedEndDate, endZone: endZone
        )
    }
}
