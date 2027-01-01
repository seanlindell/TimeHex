//
//  ThemeTests.swift
//  TimeHexTests
//

import SwiftUI
import Testing
@testable import TimeHex
import UIKit

@Suite("Theme")
@MainActor
struct ThemeTests {
    private func luminance(_ hex: UInt32) -> Double {
        UserColor.RGB(
            red: Double(hex >> 16 & 0xFF) / 255,
            green: Double(hex >> 8 & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255
        ).luminance
    }

    private func contrast(_ one: Double, _ other: Double) -> Double {
        (max(one, other) + 0.05) / (min(one, other) + 0.05)
    }

    /// White, black, yellow and blue: the running timer is drawn on the tint of any of them.
    @Test("secondary text is readable on a bucket's tint", arguments: [0xFFFFFF, 0x000000, 0xFFFF00, 0x0000FF] as [UInt32])
    func textOnATint(bucket: UInt32) {
        let palette = Palette.emerald
        for (mode, tint) in [(\ThemeColor.light, palette.lightTint), (\ThemeColor.dark, palette.darkTint)] {
            let panel = palette.panel[keyPath: mode]
            func mixed(_ shift: UInt32) -> Double {
                (Double(bucket >> shift & 0xFF) * tint + Double(panel >> shift & 0xFF) * (1 - tint)) / 255
            }
            let ground = UserColor.RGB(red: mixed(16), green: mixed(8), blue: mixed(0))
            #expect(contrast(luminance(palette.text[keyPath: mode]), ground.luminance) >= 4.5)
        }
    }

    @Test("text and buttons are readable in both modes")
    func contrastOfTheDefaultPalette() {
        let palette = Palette.emerald
        for mode in [\ThemeColor.light, \ThemeColor.dark] {
            for text in [
                palette.highlighted,
                palette.text,
                palette.muted,
                palette.primary,
                palette.error,
                palette.warning,
                palette.success,
            ] {
                for surface in [palette.panel, palette.shell] {
                    #expect(contrast(luminance(text[keyPath: mode]), luminance(surface[keyPath: mode])) >= 4.5)
                }
            }
            #expect(contrast(luminance(palette.onPrimary[keyPath: mode]), luminance(palette.primary[keyPath: mode])) >= 4.5)
            #expect(contrast(luminance(palette.onError[keyPath: mode]), luminance(palette.error[keyPath: mode])) >= 4.5)
        }
    }

    /// What user themes need: one value set at the root, and no change to a screen.
    @Test("another palette set at the root recolors a view under it")
    func paletteReachesTheScreen() throws {
        var other = Palette.emerald
        other.primary = ThemeColor(light: 0xFF0000, dark: 0x0000FF)

        for (scheme, expected) in [(ColorScheme.light, [255, 0, 0]), (.dark, [0, 0, 255])] {
            let renderer = ImageRenderer(
                content: Theme.Colors.primary
                    .frame(width: 20, height: 20)
                    .themed(other)
                    .environment(\.colorScheme, scheme)
            )
            let color = try pixel(of: #require(renderer.uiImage))
            #expect(color == expected)
        }
    }

    /// A sheet hangs from the window, not from the view that opens it.
    @Test("the palette reaches the window, where sheets take it from")
    func paletteReachesTheWindow() {
        var other = Palette.emerald
        other.primary = ThemeColor(light: 0xFF0000, dark: 0x0000FF)

        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 100, height: 100))
        let carrier = WindowPalette.Carrier(palette: other)
        window.addSubview(carrier)
        #expect(window.traitCollection[PaletteTrait.self] == other)

        carrier.palette = .emerald
        #expect(window.traitCollection[PaletteTrait.self] == .emerald)
    }

    private func pixel(of image: UIImage) throws -> [Int] {
        var data = [UInt8](repeating: 0, count: 4)
        let space = try #require(CGColorSpace(name: CGColorSpace.sRGB))
        let context = try #require(CGContext(
            data: &data, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
            space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ))
        let source = try #require(image.cgImage)
        context.draw(source, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        return data.prefix(3).map(Int.init)
    }

    @Test("Manrope is in the app, so no text falls back to the system's typeface")
    func typeface() {
        for weight in [ManropeWeight.medium, .semibold, .bold, .heavy] {
            #expect(UIFont(name: weight.rawValue, size: 12) != nil)
        }
    }

    @Test("Google Sans is in the app, for the Google sign-in button")
    func googleTypeface() {
        #expect(UIFont(name: GoogleSignInButton.fontName, size: 12) != nil)
    }
}

@Suite("Hourly activity")
struct HeatmapWeekdayTests {
    @Test("the columns start on Sunday, whatever day the locale's week starts on")
    func names() {
        #expect(HeatmapWeekday.name(0, locale: Locale(identifier: "en_GB")) == "Sunday")
        #expect(HeatmapWeekday.name(6, locale: Locale(identifier: "en_US")) == "Saturday")
        #expect(HeatmapWeekday.name(2, locale: Locale(identifier: "de_DE")) == "Dienstag")
        let chinese = Locale(identifier: "zh_CN")
        #expect(Set((0 ..< 7).map { HeatmapWeekday.initial($0, locale: chinese) }).count == 7)
    }
}

@Suite("A picked color")
struct UserColorTests {
    /// White, black, yellow, and the hues around the wheel at full strength.
    private static let picked: [UserColor.RGB] = [
        .init(red: 1, green: 1, blue: 1), .init(red: 0, green: 0, blue: 0), .init(red: 0.5, green: 0.5, blue: 0.5),
        .init(red: 1, green: 0, blue: 0), .init(red: 1, green: 1, blue: 0), .init(red: 0, green: 1, blue: 0),
        .init(red: 0, green: 1, blue: 1), .init(red: 0, green: 0, blue: 1), .init(red: 1, green: 0, blue: 1),
    ]

    @Test("reads as text on a panel in both modes", arguments: picked)
    func ink(color: UserColor.RGB) {
        #expect(1.05 / (UserColor.ink(color, .light).luminance + 0.05) >= 4.5)
        // The dark panel, #131D19.
        #expect((UserColor.ink(color, .dark).luminance + 0.05) / (0.0113 + 0.05) >= 4.5)
    }

    @Test("moves as an outline only where it would disappear")
    func edge() {
        let blue = UserColor.RGB(red: 0.15, green: 0.39, blue: 0.92)
        #expect(UserColor.edge(blue, .light) == blue)
        #expect(UserColor.edge(blue, .dark) == blue)
        #expect(UserColor.edge(.init(red: 1, green: 1, blue: 1), .light).luminance < 0.75)
        #expect(UserColor.edge(.init(red: 0, green: 0, blue: 0), .dark).luminance > 0.03)
    }
}

@Suite("Goal rows and the day band")
struct GoalAndDayLayoutTests {
    @Test("a goal's standing, in the web's words")
    func standing() {
        #expect(GoalStanding(status: .complete, duration: 100, minimum: 60, maximum: nil).text == "Met")
        #expect(GoalStanding(status: .fail, duration: 10800, minimum: 14400, maximum: nil).text == "1h short")
        #expect(GoalStanding(status: .incomplete, duration: 0, minimum: 14400, maximum: nil).text == "4h to go")
        #expect(GoalStanding(status: .over, duration: 7200, minimum: nil, maximum: 3600).text == "1h over")
        #expect(GoalStanding(status: .incomplete, duration: 7200, minimum: nil, maximum: nil).text == "Open")
        // A gap under a minute is never "0m".
        #expect(GoalStanding(status: .fail, duration: 3580, minimum: 3600, maximum: nil).text == "20s short")
        #expect(GoalStanding(status: .over, duration: 3600.4, minimum: nil, maximum: 3600).text == "1s over")
    }

    @Test("a goal's target, where a minimum of zero is none")
    func target() {
        #expect(GoalTarget.suffix(minimum: 25200, maximum: 32400) == " of 7h to 9h")
        #expect(GoalTarget.suffix(minimum: 3600, maximum: 3600) == " of exactly 1h")
        #expect(GoalTarget.suffix(minimum: 0, maximum: 3600) == " of 1h max")
        #expect(GoalTarget.suffix(minimum: 0, maximum: nil) == ", no target")
    }

    @Test("a bar leaves room past the maximum, and marks each limit on it")
    func bar() {
        let window = GoalBarLayout(duration: 3600, minimum: 3600, maximum: 7200)
        #expect(window.fill == 3600 / (7200 * 1.15))
        #expect(window.marks.count == 2)

        // A minimum on its own is the end of the bar, which needs no mark.
        #expect(GoalBarLayout(duration: 1800, minimum: 3600, maximum: nil).marks.isEmpty)
        #expect(GoalBarLayout(duration: 7200, minimum: 3600, maximum: nil).marks == [0.5])
        #expect(GoalBarLayout(duration: 0, minimum: nil, maximum: nil).fill == 0)
    }

    private func block(_ id: Int, _ start: Double, _ end: Double) -> DayBandBlock {
        DayBandBlock(
            id: id, start: Date(timeIntervalSince1970: start), end: Date(timeIntervalSince1970: end),
            code: "WRK", name: "Work", colorHex: nil
        )
    }

    @Test("blocks at the same time get lanes, and blocks that only touch don't")
    func lanes() {
        let lanes = DayBandLayout.lanes(for: [block(1, 0, 3600), block(2, 3600, 7200), block(3, 5400, 9000)])
        #expect(lanes[1] == .init(index: 0, count: 1))
        #expect(lanes[2] == .init(index: 0, count: 2))
        #expect(lanes[3] == .init(index: 1, count: 2))
    }

    @Test("a touch picks the lane under it, and the nearest block within reach")
    func hit() {
        let blocks = [block(1, 0, 100), block(2, 200, 400), block(3, 220, 380)]
        func touch(_ across: CGFloat, _ down: CGFloat) -> Int? {
            DayBandLayout.hit(blocks, at: CGPoint(x: across, y: down), reach: 16) {
                CGFloat($0.start.timeIntervalSince1970) ... CGFloat($0.end.timeIntervalSince1970)
            }
        }
        #expect(touch(300, 0.2) == 2)
        #expect(touch(300, 0.8) == 3)
        #expect(touch(110, 0.9) == 1)
        #expect(touch(150, 0.5) == nil)
        // Just past the short one, still in its lane.
        #expect(touch(385, 0.8) == 3)
    }

    @Test("a past day takes its clock from a time that is on it")
    func zoneOfAPastDay() throws {
        let newYork = try #require(TimeZone(identifier: "America/New_York"))
        let losAngeles = try #require(TimeZone(identifier: "America/Los_Angeles"))
        // 9:00 in New York on June 9 to 9:00 in Los Angeles on June 10.
        var overnight = block(1, 1_781_010_000, 1_781_107_200)
        overnight.startZone = newYork
        overnight.endZone = losAngeles
        #expect(DayBandLayout.zone(of: [overnight], on: "2026-06-10") == losAngeles)
        #expect(DayBandLayout.zone(of: [overnight], on: "2026-06-09") == newYork)
        #expect(DayBandLayout.zone(of: [block(2, 0, 100)], on: "1970-01-01") == nil)

        // 23:00 on June 9 to midnight at the end of June 10, all in New York.
        var untilMidnight = block(3, 1_781_060_400, 1_781_150_400)
        untilMidnight.startZone = newYork
        untilMidnight.endZone = newYork
        #expect(DayBandLayout.zone(of: [untilMidnight], on: "2026-06-10") == newYork)
    }

    @Test("the hour lines stay on the clock through a clock change")
    func hours() throws {
        let zone = try #require(TimeZone(identifier: "Europe/London"))
        let boundary = DayBoundary(timeZone: zone)
        let start = try boundary.startOfDay(for: #require(boundary.date(fromKey: "2026-03-29")))
        let hours = DayBandLayout.hours(from: start, to: boundary.startOfNextDay(for: start), timeZone: zone)
        #expect(hours.map(\.hour) == [6, 12, 18])
        #expect(hours.first?.date == start.addingTimeInterval(5 * 3600))

        // The Azores go from 1:00 back to midnight, which is not an hour to mark.
        let azores = try #require(TimeZone(identifier: "Atlantic/Azores"))
        let there = DayBoundary(timeZone: azores)
        let twice = try there.startOfDay(for: #require(there.date(fromKey: "2026-10-25")))
        #expect(DayBandLayout.hours(from: twice, to: there.startOfNextDay(for: twice), timeZone: azores).map(\.hour) == [6, 12, 18])
    }
}
