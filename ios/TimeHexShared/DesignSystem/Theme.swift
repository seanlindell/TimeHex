//
//  Theme.swift
//  TimeHex
//

import SwiftUI
#if canImport(UIKit)
    import UIKit
#endif

/// Color, type and spacing for the app and its widgets.
///
/// The colors come from the `Palette` in the environment, so nothing here or in
/// a screen knows which theme is on. Colors a person picked go through
/// `UserColor` instead.
///
/// The watch app is always dark, on black, and keeps the look it had before the
/// palette: it has its own set at the end of the file.
enum Theme {
    #if !os(watchOS)
        enum Colors {
            static let primary = token(\.primary)
            static let onPrimary = token(\.onPrimary)
            static let shell = token(\.shell)
            static let panel = token(\.panel)
            static let inset = token(\.inset)
            static let border = token(\.border)
            static let highlighted = token(\.highlighted)
            static let text = token(\.text)
            static let muted = token(\.muted)
            static let error = token(\.error)
            static let onError = token(\.onError)
            static let warning = token(\.warning)
            static let success = token(\.success)

            /// Stand-in for a bucket with no color, or whose stored color is not
            /// valid CSS hex (see `Color(hex:)`). Data, so it has no place in a theme.
            static let unassignedBucket = Color(UIColor { traits in
                UIColor(hex: traits.userInterfaceStyle == .dark ? 0x64748B : 0x94A3B8)
            })

            private static func token(_ path: KeyPath<Palette, ThemeColor> & Sendable) -> Color {
                Color(UIColor { traits in
                    let color = traits[PaletteTrait.self][keyPath: path]
                    return UIColor(hex: traits.userInterfaceStyle == .dark ? color.dark : color.light)
                })
            }
        }

        /// Manrope, the web's typeface, at the sizes of the system's text styles.
        /// Each one grows with Dynamic Type as the style it is named for does.
        enum Typography {
            /// `size` is in points at the default text size.
            static func manrope(_ size: CGFloat, _ weight: ManropeWeight = .medium, relativeTo style: Font.TextStyle = .body) -> Font {
                .custom(weight.rawValue, size: size, relativeTo: style)
            }

            /// A page's own title, where the system draws none.
            static let title = manrope(28, .heavy, relativeTo: .title)
            /// A panel's title.
            static let sectionTitle = manrope(18, .heavy, relativeTo: .headline)
            static let headline = manrope(16, .bold, relativeTo: .headline)
            static let body = manrope(16)
            static let bodyStrong = manrope(16, .semibold)
            static let subheadline = manrope(14.5, relativeTo: .subheadline)
            static let subheadlineStrong = manrope(14.5, .semibold, relativeTo: .subheadline)
            static let footnote = manrope(13, relativeTo: .footnote)
            static let footnoteStrong = manrope(13, .semibold, relativeTo: .footnote)
            static let caption = manrope(12, relativeTo: .caption)
            static let captionStrong = manrope(12, .semibold, relativeTo: .caption)

            /// Elapsed time. Manrope's figures are one width when asked, so a
            /// running timer doesn't shift as it ticks.
            static let timer = manrope(54, .heavy, relativeTo: .largeTitle).monospacedDigit()
            static let duration = manrope(16, .bold).monospacedDigit()
            /// Short bucket, tag and goal codes: the app's loudest mark.
            static let code = manrope(20, .heavy, relativeTo: .title3)
        }
    #endif

    enum Metrics {
        #if os(watchOS)
            static let cornerRadius: CGFloat = 12
        #else
            /// Panels.
            static let cornerRadius: CGFloat = 20
        #endif
        /// Buttons, fields and tiles inside a panel.
        static let controlRadius: CGFloat = 14
        static let rowSpacing: CGFloat = 12
        static let contentPadding: CGFloat = 16
    }
}

#if canImport(UIKit)
    extension UIColor {
        nonisolated convenience init(hex value: UInt32) {
            self.init(
                red: CGFloat((value >> 16) & 0xFF) / 255,
                green: CGFloat((value >> 8) & 0xFF) / 255,
                blue: CGFloat(value & 0xFF) / 255,
                alpha: 1
            )
        }
    }
#endif

#if os(watchOS)
    extension Theme {
        enum Colors {
            static let primary = Color(UIColor(hex: 0x4ADE80))
            static let primarySurface = Color(UIColor(hex: 0x22C55E))
            static let background = Color.black
            static let elevated = Color.white.opacity(0.12)
            static let separator = Color.white.opacity(0.18)
            static let label = Color.primary
            static let secondaryLabel = Color.secondary
            static let tertiaryLabel = Color.secondary
            static let success = Color(UIColor(hex: 0x4ADE80))
            static let over = Color(UIColor(hex: 0xFB923C))
            static let danger = Color(UIColor(hex: 0xF87171))
            static let unassignedBucket = Color(UIColor(hex: 0x64748B))
        }

        enum Typography {
            static let timer = Font.system(size: 56, weight: .bold, design: .rounded).monospacedDigit()
            static let duration = Font.system(.body, design: .rounded).monospacedDigit()
            static let code = Font.system(.title3, design: .rounded).weight(.bold)
            static let sectionTitle = Font.headline
        }
    }
#endif

/// The weights of Manrope the app uses, by the names in the font file.
nonisolated enum ManropeWeight: String {
    case medium = "Manrope-Medium"
    case semibold = "Manrope-SemiBold"
    case bold = "Manrope-Bold"
    case heavy = "Manrope-ExtraBold"
}
