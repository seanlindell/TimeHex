//
//  Epoch.swift
//  TimeHex
//

import Foundation

/// Conversions for the API's numeric timestamps.
///
/// The API is not uniform about units, and the difference is silent if you get
/// it wrong (a seconds value read as milliseconds lands in 1970):
///
/// - **Seconds** — everything time-tracking related: `time_entries.start_time`
///   / `end_time`, `time_flows.start_time`, goal periods. Stored as integers,
///   but some values are *computed* server-side with Luxon's `toSeconds()` and
///   arrive fractional, so always decode these as `Double`.
/// - **Milliseconds** — `ApiKeyView.CreatedAt` only, which is written with
///   JavaScript's `Date.now()`.
nonisolated enum Epoch {
    static func date(seconds: Double) -> Date {
        Date(timeIntervalSince1970: seconds)
    }

    static func date(milliseconds: Double) -> Date {
        Date(timeIntervalSince1970: milliseconds / 1000)
    }

    /// Whole seconds since 1970, the form the API expects in request bodies.
    static func seconds(from date: Date) -> Int {
        Int(date.timeIntervalSince1970.rounded(.down))
    }
}
