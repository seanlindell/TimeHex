//
//  Palette.swift
//  TimeHex
//

import SwiftUI
#if canImport(UIKit)
    import UIKit
#endif

/// One color of a theme, as it is in light and in dark mode.
nonisolated struct ThemeColor: Hashable, Sendable {
    let light: UInt32
    let dark: UInt32
}

/// Every color the app itself paints with, as one value.
///
/// A theme is one of these: a second palette recolors the app without a change
/// to any screen. The names and the meanings are the web's (`main.css`) and the
/// Android app's, so the three can share a theme. Colors a person picked
/// (buckets, tags, goals) and the score gradient are data and are not in here.
nonisolated struct Palette: Hashable, Sendable {
    /// Actions, selection and links.
    var primary: ThemeColor
    /// Text and icons on a `primary` fill.
    var onPrimary: ThemeColor
    /// The page behind the panels.
    var shell: ThemeColor
    /// Cards and list rows.
    var panel: ThemeColor
    /// Wells and tracks: the empty part of a bar.
    var inset: ThemeColor
    var border: ThemeColor
    /// Titles and the numbers that matter.
    var highlighted: ThemeColor
    var text: ThemeColor
    /// Secondary text. Holds 4.5:1 on `shell` and on `panel`.
    var muted: ThemeColor
    var error: ThemeColor
    /// Text and icons on an `error` fill.
    var onError: ThemeColor
    var warning: ThemeColor
    var success: ThemeColor
    /// How much of a bucket's color tints a block's background.
    var lightTint = 0.09
    var darkTint = 0.16

    /// The web's emerald on its green-tinted greys.
    static let emerald = Palette(
        primary: ThemeColor(light: 0x007A55, dark: 0x00BC7D),
        onPrimary: ThemeColor(light: 0xFFFFFF, dark: 0x0A110E),
        shell: ThemeColor(light: 0xF5F8F6, dark: 0x0A110E),
        panel: ThemeColor(light: 0xFFFFFF, dark: 0x131D19),
        inset: ThemeColor(light: 0xD9E2DD, dark: 0x33423B),
        border: ThemeColor(light: 0xD9E2DD, dark: 0x2A3932),
        highlighted: ThemeColor(light: 0x0A110E, dark: 0xFFFFFF),
        text: ThemeColor(light: 0x1F2C26, dark: 0xD9E2DD),
        muted: ThemeColor(light: 0x5B6E65, dark: 0x93A69D),
        error: ThemeColor(light: 0xC10007, dark: 0xFF6467),
        onError: ThemeColor(light: 0xFFFFFF, dark: 0x0A110E),
        warning: ThemeColor(light: 0x894B00, dark: 0xFDC700),
        success: ThemeColor(light: 0x016630, dark: 0x05DF72)
    )
}

#if canImport(UIKit) && !os(watchOS)
    /// Carries the palette down the view tree, in SwiftUI's environment and in
    /// UIKit's traits at once. The bars, pickers and menus are UIKit's, and a
    /// color made by `Theme.Colors` finds its palette in either one.
    nonisolated struct PaletteTrait: UITraitDefinition {
        static let defaultValue = Palette.emerald
        static let affectsColorAppearance = true
        static let name = "Palette"
        static let identifier = "net.timehex.palette"
    }

    private nonisolated struct PaletteKey: UITraitBridgedEnvironmentKey {
        static let defaultValue = Palette.emerald

        static func read(from traits: UITraitCollection) -> Palette {
            traits[PaletteTrait.self]
        }

        static func write(to traits: inout any UIMutableTraits, value: Palette) {
            traits[PaletteTrait.self] = value
        }
    }

    extension EnvironmentValues {
        /// The theme in use. Set once, at the root of the app or of a widget.
        var palette: Palette {
            get { self[PaletteKey.self] }
            set { self[PaletteKey.self] = newValue }
        }
    }
#endif
