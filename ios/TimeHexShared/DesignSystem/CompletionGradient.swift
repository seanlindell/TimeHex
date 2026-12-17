//
//  CompletionGradient.swift
//  TimeHex
//

import SwiftUI

/// Colour for a goal-completion percentage, matching the web exactly.
///
/// Ported from `app/utils/getGradientColor.ts`: red at 0%, through orange,
/// yellow and green, to cyan at 100%, interpolated in sRGB between fixed stops.
/// The calendar's month colours are the acceptance criterion for iOS M4, so
/// this has to agree with the web stop for stop rather than being "a red-green
/// ramp" — a different curve would put a visibly different colour on the same
/// day.
///
/// Values outside 0...100 clamp, which is load-bearing: a day whose goals ran
/// far over their maximums has a *negative* percentage.
nonisolated enum CompletionGradient {
    private struct Stop {
        let position: Double
        let red: Double
        let green: Double
        let blue: Double
    }

    private static let stops: [Stop] = [
        Stop(position: 0, red: 255, green: 0, blue: 0),
        Stop(position: 25, red: 255, green: 165, blue: 0),
        Stop(position: 50, red: 255, green: 255, blue: 0),
        Stop(position: 75, red: 0, green: 255, blue: 0),
        Stop(position: 100, red: 45, green: 237, blue: 255),
    ]

    /// An interpolated colour in 0–255 channel values, the form the web's hex
    /// string is built from. Returned instead of a `Color` so tests can compare
    /// channels, which `Color` doesn't expose.
    struct Channels: Equatable {
        let red: Double
        let green: Double
        let blue: Double
    }

    /// - Parameter percentage: 0–100. Clamped.
    static func color(for percentage: Double) -> Color {
        let channels = components(for: percentage)
        return Color(
            .sRGB,
            red: channels.red / 255,
            green: channels.green / 255,
            blue: channels.blue / 255,
            opacity: 1
        )
    }

    static func components(for percentage: Double) -> Channels {
        let clamped = min(max(percentage, 0), 100)

        var lower = stops[0]
        var upper = stops[stops.count - 1]

        for index in 0 ..< (stops.count - 1) where clamped >= stops[index].position && clamped <= stops[index + 1].position {
            lower = stops[index]
            upper = stops[index + 1]
            break
        }

        let range = upper.position - lower.position
        let factor = range == 0 ? 0 : (clamped - lower.position) / range

        // Rounded to match the web's `Math.round` before it converts to hex, so
        // both clients land on the same value rather than one off.
        return Channels(
            red: (lower.red + (upper.red - lower.red) * factor).rounded(),
            green: (lower.green + (upper.green - lower.green) * factor).rounded(),
            blue: (lower.blue + (upper.blue - lower.blue) * factor).rounded()
        )
    }

    /// A percentage rendered the way the web does — two decimals and a sign.
    static func text(_ percentage: Double, locale: Locale = .autoupdatingCurrent) -> String {
        let value = abs(percentage) < 0.005 ? 0 : percentage
        return (value / 100).formatted(.percent.precision(.fractionLength(2)).locale(locale))
    }
}

#Preview("Gradient") {
    VStack(spacing: 2) {
        ForEach(Array(stride(from: 0.0, through: 100.0, by: 5)), id: \.self) { value in
            HStack {
                Text(CompletionGradient.text(value))
                    .font(Theme.Typography.duration)
                Spacer()
            }
            .padding(.horizontal, 8)
            .frame(height: 22)
            .background(CompletionGradient.color(for: value))
        }
    }
    .padding()
}
