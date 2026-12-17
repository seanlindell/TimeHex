//
//  CompletionGradientTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #83 acceptance is "month colours match the web calendar", so the port of
/// `getGradientColor` is pinned stop for stop against the TypeScript original.
@Suite("Completion gradient")
struct CompletionGradientTests {
    private func components(_ value: Double) -> CompletionGradient.Channels {
        CompletionGradient.components(for: value)
    }

    private func rgb(_ red: Double, _ green: Double, _ blue: Double) -> CompletionGradient.Channels {
        CompletionGradient.Channels(red: red, green: green, blue: blue)
    }

    @Test("every stop lands on the web's exact RGB")
    func stops() {
        #expect(components(0) == rgb(255, 0, 0))
        #expect(components(25) == rgb(255, 165, 0))
        #expect(components(50) == rgb(255, 255, 0))
        #expect(components(75) == rgb(0, 255, 0))
        #expect(components(100) == rgb(45, 237, 255))
    }

    @Test("values between stops interpolate the way the web rounds them")
    func interpolation() {
        // Halfway from red to orange: green is 165/2 = 82.5, rounded to 83 by
        // `Math.round`, which rounds .5 up — as does `Double.rounded()`.
        #expect(components(12.5) == rgb(255, 83, 0))
        // Halfway from yellow to green.
        #expect(components(62.5) == rgb(128, 255, 0))
    }

    @Test("out-of-range percentages clamp instead of extrapolating")
    func clamping() {
        // A day whose goals ran far past their maximums is genuinely negative.
        #expect(components(-250) == components(0))
        #expect(components(140) == components(100))
    }

    @Test("percentages are printed to two decimals, like the web")
    func text() {
        let locale = Locale(identifier: "en_US")
        #expect(CompletionGradient.text(8.7654, locale: locale) == "8.77%")
        #expect(CompletionGradient.text(100, locale: locale) == "100.00%")
        #expect(CompletionGradient.text(-12.5, locale: locale) == "-12.50%")
    }
}
