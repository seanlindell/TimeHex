//
//  UserColor.swift
//  TimeHex
//

import SwiftUI

/// The ways a color that a person picked is painted, as on the web.
///
/// People pick white, black and yellow buckets. A dot or a bar shows the color
/// as it is (`Color.bucket`); text and outlines hold its lightness where it can
/// be read, and keep its hue.
nonisolated enum UserColor {
    /// The two modes a color has to be read in.
    enum Mode { case light, dark }

    /// For text and icons: 4.5:1 or better on a panel, on the page and on the color's own tint.
    static func ink(_ rgb: RGB, _ mode: Mode) -> RGB {
        clamped(rgb, mode == .light ? 0 ... 0.46 : 0.79 ... 1)
    }

    /// For an outline: only a near-white one in light mode, or a near-black one in dark mode, moves.
    static func edge(_ rgb: RGB, _ mode: Mode) -> RGB {
        clamped(rgb, mode == .light ? 0 ... 0.88 : 0.4 ... 1)
    }

    /// Whether black reads better than white on a solid fill of the color.
    static func isLight(_ rgb: RGB) -> Bool {
        rgb.luminance > 0.179
    }

    /// Channels from 0 to 1, in sRGB.
    struct RGB: Hashable {
        var red: Double
        var green: Double
        var blue: Double

        var luminance: Double {
            0.2126 * Self.linear(red) + 0.7152 * Self.linear(green) + 0.0722 * Self.linear(blue)
        }

        static func linear(_ value: Double) -> Double {
            value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
        }

        static func encoded(_ value: Double) -> Double {
            let clamped = min(max(value, 0), 1)
            return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * pow(clamped, 1 / 2.4) - 0.055
        }
    }

    /// Moves the color's OKLab lightness into `range` and leaves its hue alone.
    /// Chroma is lowered when the result would fall outside sRGB, as CSS does.
    private static func clamped(_ rgb: RGB, _ range: ClosedRange<Double>) -> RGB {
        let lab = OKLab(rgb)
        let lightness = min(max(lab.lightness, range.lowerBound), range.upperBound)
        guard abs(lightness - lab.lightness) > 0.0001 else { return rgb }

        var low = 0.0
        var high = 1.0
        if OKLab(lightness: lightness, greenRed: lab.greenRed, blueYellow: lab.blueYellow).isInGamut {
            low = 1
        } else {
            for _ in 0 ..< 12 {
                let middle = (low + high) / 2
                if OKLab(lightness: lightness, greenRed: lab.greenRed * middle, blueYellow: lab.blueYellow * middle).isInGamut {
                    low = middle
                } else {
                    high = middle
                }
            }
        }
        return OKLab(lightness: lightness, greenRed: lab.greenRed * low, blueYellow: lab.blueYellow * low).rgb
    }

    private struct OKLab {
        var lightness: Double
        var greenRed: Double
        var blueYellow: Double

        init(lightness: Double, greenRed: Double, blueYellow: Double) {
            self.lightness = lightness
            self.greenRed = greenRed
            self.blueYellow = blueYellow
        }

        init(_ rgb: RGB) {
            let red = RGB.linear(rgb.red)
            let green = RGB.linear(rgb.green)
            let blue = RGB.linear(rgb.blue)
            let long = cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
            let medium = cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
            let short = cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
            lightness = 0.2104542553 * long + 0.7936177850 * medium - 0.0040720468 * short
            greenRed = 1.9779984951 * long - 2.4285922050 * medium + 0.4505937099 * short
            blueYellow = 0.0259040371 * long + 0.7827717662 * medium - 0.8086757660 * short
        }

        private var linear: [Double] {
            let long = pow(lightness + 0.3963377774 * greenRed + 0.2158037573 * blueYellow, 3)
            let medium = pow(lightness - 0.1055613458 * greenRed - 0.0638541728 * blueYellow, 3)
            let short = pow(lightness - 0.0894841775 * greenRed - 1.2914855480 * blueYellow, 3)
            return [
                4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
                -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
                -0.0041960863 * long - 0.7034186147 * medium + 1.7076147010 * short,
            ]
        }

        var isInGamut: Bool {
            linear.allSatisfy { (-0.001 ... 1.001).contains($0) }
        }

        var rgb: RGB {
            let channels = linear
            return RGB(red: RGB.encoded(channels[0]), green: RGB.encoded(channels[1]), blue: RGB.encoded(channels[2]))
        }
    }
}

#if canImport(UIKit) && !os(watchOS)
    import UIKit

    extension Color {
        /// A bucket's, tag's or goal's color for text (`UserColor.ink`).
        static func ink(_ hex: String?) -> Color {
            adapted(hex, UserColor.ink)
        }

        /// The same color for an outline (`UserColor.edge`).
        static func edge(_ hex: String?) -> Color {
            adapted(hex, UserColor.edge)
        }

        /// The same color as a faint background, as strong as the theme says.
        static func tint(_ hex: String?) -> Color {
            let base = UIColor(bucket(hex))
            return Color(UIColor { traits in
                let palette = traits[PaletteTrait.self]
                return base.resolvedColor(with: traits)
                    .withAlphaComponent(traits.userInterfaceStyle == .dark ? palette.darkTint : palette.lightTint)
            })
        }

        /// Black or white, whichever reads on a solid fill of the color.
        static func inkOn(_ hex: String?) -> Color {
            let base = UIColor(bucket(hex))
            return Color(UIColor { UserColor.isLight(base.resolvedColor(with: $0).rgb) ? .black : .white })
        }

        private static func adapted(_ hex: String?,
                                    _ adapt: @escaping @Sendable (UserColor.RGB, UserColor.Mode) -> UserColor.RGB) -> Color {
            let base = UIColor(bucket(hex))
            return Color(UIColor { traits in
                let result = adapt(base.resolvedColor(with: traits).rgb, traits.userInterfaceStyle == .dark ? .dark : .light)
                return UIColor(red: result.red, green: result.green, blue: result.blue, alpha: 1)
            })
        }
    }

    private extension UIColor {
        var rgb: UserColor.RGB {
            var red: CGFloat = 0
            var green: CGFloat = 0
            var blue: CGFloat = 0
            getRed(&red, green: &green, blue: &blue, alpha: nil)
            return UserColor.RGB(red: red, green: green, blue: blue)
        }
    }
#endif
