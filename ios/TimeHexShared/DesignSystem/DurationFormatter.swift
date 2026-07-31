//
//  DurationFormatter.swift
//  TimeHex
//

import Foundation

/// Duration strings that match the web app character for character.
///
/// Ported from `app/utils/formatDuration.ts`: hours are not zero-padded and are
/// omitted entirely below one hour, so 90 seconds is "01:30" and 3690 seconds is
/// "1:01:30". Deliberately not `Duration.formatted` or `DateComponentsFormatter`,
/// whose output ("1h 1m 30s") wouldn't line up with the server-rendered
/// `FormattedDuration` strings the same screens display.
nonisolated enum DurationFormatter {
    /// - Parameter alwaysShowHours: keep the hours component below 1h, so a
    ///   running timer doesn't reflow from "59:58" to "1:00:00".
    static func string(seconds: TimeInterval, alwaysShowHours: Bool = false) -> String {
        // Guard against a negative interval (clock skew, an entry edited to end
        // before it started); the JS version would render "-1:-30".
        let total = max(seconds, 0)

        let hours = Int(total / 3600)
        let minutes = Int(total.truncatingRemainder(dividingBy: 3600) / 60)
        let secs = Int(total.truncatingRemainder(dividingBy: 60))

        if hours == 0, !alwaysShowHours {
            return String(format: "%02d:%02d", minutes, secs)
        }
        return String(format: "%d:%02d:%02d", hours, minutes, secs)
    }

    /// Compact form for dense lists — "2h 5m", "45m".
    static func compact(seconds: TimeInterval) -> String {
        let total = max(seconds, 0)
        let hours = Int(total / 3600)
        let minutes = Int(total.truncatingRemainder(dividingBy: 3600) / 60)

        if hours == 0 {
            return "\(minutes)m"
        }
        return minutes == 0 ? "\(hours)h" : "\(hours)h \(minutes)m"
    }
}
