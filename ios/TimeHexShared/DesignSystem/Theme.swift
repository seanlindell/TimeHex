//
//  Theme.swift
//  TimeHex
//

import SwiftUI
#if canImport(UIKit)
    import UIKit
#endif

/// Color and typography tokens for the app.
///
/// The web app runs Nuxt UI on its stock palette — `primary: green`,
/// `neutral: slate`, with no overrides in `main.css` or `nuxt.config.ts` — so
/// "matching TimeHex branding" means matching those defaults. The values below
/// are Tailwind's green/slate scales, which is what Nuxt UI resolves to.
///
/// User-chosen colors (buckets, tags, goals) are *not* in here: those come from
/// the API as hex strings and go through `Color.bucket(_:)`.
enum Theme {
    enum Colors {
        /// Brand green. The darker 600 step in light mode keeps text legible on
        /// white; the lighter 400 step avoids the muddiness green-600 has on black.
        static let primary = adaptive(light: hex(0x16A34A), dark: hex(0x4ADE80))
        /// For filled surfaces where the primary is the background, not the text.
        static let primarySurface = adaptive(light: hex(0x22C55E), dark: hex(0x22C55E))

        // Surfaces and text deliberately track the *system* colors rather than
        // Tailwind's slate scale. Native containers (List, NavigationStack, the
        // tab bar) paint themselves with system colors, so a hand-picked slate
        // put two different blacks in the same app — the sign-in screen on
        // slate-950 against a pure-black tab shell. Deferring to the system also
        // picks up Increase Contrast and future OS changes for free.
        //
        // watchOS has no such colors: it is always dark, on black.
        #if os(watchOS)
            static let background = Color.black
            static let elevated = Color.white.opacity(0.12)
            static let separator = Color.white.opacity(0.18)

            static let label = Color.primary
            static let secondaryLabel = Color.secondary
            static let tertiaryLabel = Color.secondary
        #else
            static let background = Color(.systemBackground)
            /// Cards and rows lifted off the background.
            static let elevated = Color(.secondarySystemGroupedBackground)
            static let separator = Color(.separator)

            static let label = Color(.label)
            static let secondaryLabel = Color(.secondaryLabel)
            static let tertiaryLabel = Color(.tertiaryLabel)
        #endif

        static let success = adaptive(light: hex(0x16A34A), dark: hex(0x4ADE80))
        /// Goals that ran past their maximum.
        static let over = adaptive(light: hex(0xEA580C), dark: hex(0xFB923C))
        static let danger = adaptive(light: hex(0xDC2626), dark: hex(0xF87171))

        /// Stand-in for a bucket with no color, or whose stored color is not
        /// valid CSS hex (see `Color(hex:)`).
        static let unassignedBucket = adaptive(light: hex(0x94A3B8), dark: hex(0x64748B))

        private static func hex(_ value: UInt32) -> Color {
            Color(
                .sRGB,
                red: Double((value >> 16) & 0xFF) / 255.0,
                green: Double((value >> 8) & 0xFF) / 255.0,
                blue: Double(value & 0xFF) / 255.0,
                opacity: 1
            )
        }

        /// Resolves per-trait so light/dark both work without an asset catalog.
        private static func adaptive(light: Color, dark: Color) -> Color {
            #if os(watchOS)
                dark
            #elseif canImport(UIKit)
                Color(UIColor { traits in
                    traits.userInterfaceStyle == .dark ? UIColor(dark) : UIColor(light)
                })
            #else
                light
            #endif
        }
    }

    enum Typography {
        /// Elapsed time and durations. Monospaced digits stop the layout from
        /// jittering as a running timer ticks.
        static let timer = Font.system(size: 56, weight: .bold, design: .rounded).monospacedDigit()
        static let duration = Font.system(.body, design: .rounded).monospacedDigit()
        /// Short bucket/goal codes, which the web renders large and bold.
        static let code = Font.system(.title3, design: .rounded).weight(.bold)
        static let sectionTitle = Font.headline
    }

    enum Metrics {
        static let cornerRadius: CGFloat = 12
        static let rowSpacing: CGFloat = 12
        static let contentPadding: CGFloat = 16
    }
}
