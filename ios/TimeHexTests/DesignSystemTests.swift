//
//  DesignSystemTests.swift
//  TimeHexTests
//

import SwiftUI
import Testing
@testable import TimeHex

@Suite("Color hex parsing")
struct ColorHexTests {
    @Test("accepts every CSS hex form", arguments: [
        "#22c55e", "22c55e", "#22C55E", "#f80", "#f80f", "#22c55eff",
    ])
    func acceptsValidHex(value: String) {
        #expect(Color(hex: value) != nil)
    }

    @Test("rejects what CSS rejects", arguments: [
        "#a3f2c", // 5 digits — what the web's "Random Color" button can emit
        "#12", "#1234567", "#gg0000", "rgb(1,2,3)", "red", "", "#",
    ])
    func rejectsInvalidHex(value: String) {
        #expect(Color(hex: value) == nil)
    }

    @Test("a nil color is not a parse failure to guess at")
    func rejectsNil() {
        #expect(Color(hex: nil) == nil)
    }

    @Test("shorthand expands the way CSS does")
    func shorthandMatchesLonghand() {
        // #f80 must equal #ff8800, not #f08000.
        #expect(Color(hex: "#f80") == Color(hex: "#ff8800"))
        #expect(Color(hex: "#abc") == Color(hex: "#aabbcc"))
    }

    @Test("malformed and missing colors fall back instead of rendering black")
    func fallsBackToTheme() {
        #expect(Color.bucket("#a3f2c") == Theme.Colors.unassignedBucket)
        #expect(Color.bucket(nil) == Theme.Colors.unassignedBucket)
        #expect(Color.bucket("#22c55e") != Theme.Colors.unassignedBucket)
    }

    @Test("what the management forms write parses back to the same color")
    func hexStringRoundTrips() {
        for value in ["#22c55e", "#000000", "#ffffff", "#3b82f6"] {
            #expect(Color(hex: value)?.hexString == value)
        }
    }

    @Test("a hex string is always six lower-case digits with a hash")
    func hexStringShape() {
        // Shorthand and upper case both normalize, so nothing the picker writes
        // can land in the 5-digit form `Color(hex:)` rejects.
        #expect(Color(hex: "#F80")?.hexString == "#ff8800")

        for _ in 0 ..< 32 {
            let random = Color.randomBucketHex()
            #expect(random.count == 7)
            #expect(random.hasPrefix("#"))
            #expect(Color(hex: random) != nil)
        }
    }
}

/// The 3–4 capital-character rule the web enforces on bucket, tag, and goal
/// codes. Matched here so a code created in the app is one the web can edit.
@Suite("Code rules")
struct CodeRulesTests {
    @Test("accepts what the web accepts", arguments: ["DW1", "FOCU", "ABC", "1234"])
    func accepts(code: String) {
        #expect(CodeRules.isValid(code))
    }

    /// "ÅBC" is upper-case and all letters, so only the ASCII check refuses it —
    /// and the server's `[A-Z0-9]` does, whatever this rule says.
    @Test("rejects what the web rejects", arguments: ["", "DW", "TOOLONG", "focu", "Focu", "A B", "AB-C", "ÅBC", "AB€"])
    func rejects(code: String) {
        #expect(!CodeRules.isValid(code))
    }
}

/// An entry that crosses midnight has to say so, or it reads as ending before
/// it started — the common case under the `end_time` split setting.
@Suite("Day offset marker")
struct DayOffsetMarkerTests {
    @Test("a range inside one day gets no marker")
    func sameDay() {
        #expect(DayOffsetMarker.text(offset: 0) == nil)
        #expect(DayOffsetMarker.appended(to: "9:00 AM – 5:00 PM", offset: 0) == "9:00 AM – 5:00 PM")
    }

    @Test("crossing midnight is marked, signed", arguments: [
        (1, "+1"), (2, "+2"), (-1, "-1"),
    ])
    func crossingMidnight(offset: Int, expected: String) {
        #expect(DayOffsetMarker.text(offset: offset) == expected)
    }

    @Test("the marker is appended after the times, not folded into them")
    func appendedForm() {
        #expect(DayOffsetMarker.appended(to: "5:45 PM – 12:30 PM", offset: 1) == "5:45 PM – 12:30 PM +1")
    }

    @Test("VoiceOver hears words rather than a signed number")
    func spokenForm() {
        #expect(DayOffsetMarker.spoken("5:45 PM – 12:30 PM", offset: 0) == "5:45 PM – 12:30 PM")
        #expect(DayOffsetMarker.spoken("5:45 PM – 12:30 PM", offset: 1) == "5:45 PM – 12:30 PM, next day")
        #expect(DayOffsetMarker.spoken("a – b", offset: 3) == "a – b, 3 days later")
        #expect(DayOffsetMarker.spoken("a – b", offset: -1) == "a – b, previous day")
        #expect(DayOffsetMarker.spoken("a – b", offset: -2) == "a – b, 2 days earlier")
    }
}

@Suite("Duration formatting")
struct DurationFormatterTests {
    @Test("matches the web's formatDuration", arguments: [
        (0.0, "00:00"),
        (59.0, "00:59"),
        (90.0, "01:30"),
        (3599.0, "59:59"),
        // Hours appear once there is one, and are not zero-padded.
        (3600.0, "1:00:00"),
        (3690.0, "1:01:30"),
        (36000.0, "10:00:00"),
    ])
    func formatsLikeTheWeb(seconds: Double, expected: String) {
        #expect(DurationFormatter.string(seconds: seconds) == expected)
    }

    @Test("fractional seconds truncate rather than round up")
    func truncatesFractions() {
        // Server durations arrive fractional; 59.9s must not read as "01:00".
        #expect(DurationFormatter.string(seconds: 59.9) == "00:59")
    }

    @Test("a negative duration clamps to zero instead of rendering garbage")
    func clampsNegative() {
        // The JS original would produce "-1:-30" here.
        #expect(DurationFormatter.string(seconds: -90) == "00:00")
    }

    @Test("hours can be forced so a running timer doesn't reflow")
    func alwaysShowHours() {
        #expect(DurationFormatter.string(seconds: 90, alwaysShowHours: true) == "0:01:30")
    }

    @Test("compact form", arguments: [
        (0.0, "0m"), (1800.0, "30m"), (3600.0, "1h"), (7500.0, "2h 5m"),
    ])
    func compactForm(seconds: Double, expected: String) {
        #expect(DurationFormatter.compact(seconds: seconds) == expected)
    }
}

@Suite("Apple sign-in nonce")
struct AppleSignInTests {
    @Test("hashes to lowercase hex of the expected length")
    func hashFormat() {
        let hash = AppleSignIn.sha256Hex("nonce")
        // Hoisted out of `#expect`: the macro can't see through `allSatisfy`'s
        // `rethrows` and reports it as an unhandled throwing call.
        let isAllHexDigits = hash.allSatisfy(\.isHexDigit)

        #expect(hash.count == 64)
        #expect(hash == hash.lowercased())
        #expect(isAllHexDigits)
    }

    @Test("matches the server's createHash('sha256').update(x).digest('hex')")
    func matchesServerHashing() {
        // Reference value produced by the server's own hashing call:
        // node -e 'crypto.createHash("sha256").update("nonce").digest("hex")'
        #expect(
            AppleSignIn.sha256Hex("nonce")
                == "78377b525757b494427f89014f97d79928f3938d14eb51e20fb5dec9834eb304"
        )
    }

    @Test("raw nonces are the requested length and not repeated")
    func nonceGeneration() {
        let first = AppleSignIn.makeRawNonce()
        let second = AppleSignIn.makeRawNonce()

        #expect(first.count == 32)
        #expect(first != second)
    }
}
