//
//  Color+Hex.swift
//  TimeHex
//

import SwiftUI
#if canImport(UIKit)
    import UIKit
#endif

extension Color {
    /// Parses a bucket/tag/goal color exactly as a browser would.
    ///
    /// These strings are stored free-form: the web writes whatever the color
    /// picker produced straight into `color:` / `border-color:`, so the app has
    /// to agree with CSS about what is valid. Accepts the four CSS hex forms —
    /// `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA` — case-insensitively, with or
    /// without the leading `#`.
    ///
    /// Returns nil for anything else, which is what CSS does too: an invalid
    /// hex is simply ignored and the element keeps its inherited color. That
    /// case is still reachable in real data: the web's "Random Color" button
    /// used to build its string with
    /// `Math.floor(Math.random() * 16777215).toString(16)`, which drops leading
    /// zeros and so produced a 5-digit (invalid) hex roughly one time in 16.
    /// New colors are padded and the API now rejects unreadable ones, but rows
    /// written before that were never rewritten. Callers should fall back to a
    /// theme color rather than showing black.
    init?(hex: String?) {
        guard let hex else { return nil }

        var value = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if value.hasPrefix("#") {
            value.removeFirst()
        }

        guard value.allSatisfy(\.isHexDigit) else { return nil }

        let red: Double
        let green: Double
        let blue: Double
        var alpha = 1.0

        switch value.count {
        case 3, 4:
            // Shorthand: each digit is doubled, so "f80" means "ff8800".
            let digits = value.map { Double(UInt8(String($0), radix: 16) ?? 0) / 15.0 }
            red = digits[0]
            green = digits[1]
            blue = digits[2]
            if digits.count == 4 {
                alpha = digits[3]
            }
        case 6, 8:
            guard let number = UInt32(value, radix: 16) else { return nil }
            if value.count == 6 {
                red = Double((number >> 16) & 0xFF) / 255.0
                green = Double((number >> 8) & 0xFF) / 255.0
                blue = Double(number & 0xFF) / 255.0
            } else {
                red = Double((number >> 24) & 0xFF) / 255.0
                green = Double((number >> 16) & 0xFF) / 255.0
                blue = Double((number >> 8) & 0xFF) / 255.0
                alpha = Double(number & 0xFF) / 255.0
            }
        default:
            return nil
        }

        self.init(.sRGB, red: red, green: green, blue: blue, opacity: alpha)
    }

    /// Parses a stored color, falling back to a readable theme color when the
    /// stored value is missing or malformed.
    static func bucket(_ hex: String?) -> Color {
        Color(hex: hex) ?? Theme.Colors.unassignedBucket
    }

    /// Lower-case `#rrggbb`, which is what the management forms store.
    ///
    /// Always six digits and always prefixed, so the value round-trips through
    /// `Color(hex:)`, through the web's color input, and past the API's own
    /// check on the format.
    /// Colors from a `ColorPicker` can be outside sRGB (the wheel works in
    /// extended sRGB), so each component is clamped rather than wrapped.
    var hexString: String {
        #if canImport(UIKit)
            var red: CGFloat = 0
            var green: CGFloat = 0
            var blue: CGFloat = 0
            var alpha: CGFloat = 0
            UIColor(self).getRed(&red, green: &green, blue: &blue, alpha: &alpha)

            let channels = [red, green, blue].map { Int((Swift.min(Swift.max($0, 0), 1) * 255).rounded()) }
            return String(format: "#%02x%02x%02x", channels[0], channels[1], channels[2])
        #else
            return "#000000"
        #endif
    }

    /// A random `#rrggbb`, for the form's "Random" button.
    ///
    /// Generated in HSB with the saturation and brightness pinned high, so what
    /// comes out is always a usable chip color — the web's version picks a raw
    /// 24-bit integer and regularly lands on near-black.
    static func randomBucketHex() -> String {
        Color(hue: Double.random(in: 0 ..< 1), saturation: 0.65, brightness: 0.85).hexString
    }
}
