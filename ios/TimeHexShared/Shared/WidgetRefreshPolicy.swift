//
//  WidgetRefreshPolicy.swift
//  TimeHex
//

import Foundation

/// How often the Home Screen widgets ask for new data.
///
/// WidgetKit budgets reloads per app per day, so these intervals are a
/// *backstop*, not the main mechanism: the app reloads timelines directly
/// (`TrackingSync`) after anything that changes a flow, including flows started
/// from Siri or from a widget button. What the backstop actually covers is a
/// change made somewhere TimeHex can't see — the web app, or another device.
///
/// Nothing here has to account for the elapsed timer. `Text(timerInterval:)` is
/// advanced by the system, so a running flow's seconds keep ticking between
/// reloads without a single timeline entry being spent on them.
nonisolated enum WidgetRefreshPolicy {
    /// Signed out, nothing can change until the app is opened — and opening it
    /// reloads the timelines anyway.
    static let signedOut: TimeInterval = 60 * 60
    /// Idle: the cost of being a few minutes late to "a flow started on the
    /// web" is low.
    static let idle: TimeInterval = 30 * 60
    /// Running: the case where a wrong Home Screen reading is most visible, so
    /// the shortest of the three.
    static let running: TimeInterval = 15 * 60

    static func interval(isSignedOut: Bool, isRunning: Bool) -> TimeInterval {
        if isSignedOut {
            return signedOut
        }
        return isRunning ? running : idle
    }

    static func nextReload(after date: Date, isSignedOut: Bool, isRunning: Bool) -> Date {
        date.addingTimeInterval(interval(isSignedOut: isSignedOut, isRunning: isRunning))
    }
}
