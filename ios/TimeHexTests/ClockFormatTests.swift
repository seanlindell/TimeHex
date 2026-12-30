//
//  ClockFormatTests.swift
//  TimeHexTests
//

import SwiftUI
import Testing
@testable import TimeHex
import UIKit

/// The account's 12-hour / 24-hour setting (#356): read leniently, applied over
/// the device's clock, and followed by screens and pickers that are already open.
@Suite("Clock format")
@MainActor
struct ClockFormatTests {
    /// A device on each clock. The preference is a keyword on the locale, which
    /// is how it reaches formatters and pickers alike.
    private nonisolated static let twelveHourDevice = Locale(identifier: "en_US@hours=h12")
    private nonisolated static let twentyFourHourDevice = Locale(identifier: "en_US@hours=h23")

    /// 15:05 UTC on 1 January 1970.
    private nonisolated static let afternoon = Date(timeIntervalSince1970: 15 * 3600 + 5 * 60)

    private static func settingsJSON(clock: String?) -> String {
        guard let clock else { return Fixtures.settings }
        return Fixtures.settings.replacingOccurrences(of: "{\n", with: "{\n  \"ClockFormat\": \(clock),\n")
    }

    // MARK: - Decoding

    @Test("user/settings carries the clock", arguments: [
        (#""automatic""#, ClockFormat.automatic),
        (#""12_hour""#, .twelveHour),
        (#""24_hour""#, .twentyFourHour),
    ])
    func decodes(json: String, expected: ClockFormat) throws {
        let settings = try JSONDecoder().decode(UserSettings.self, from: Fixtures.data(Self.settingsJSON(clock: json)))
        #expect(settings.clockFormat == expected)
    }

    @Test("an unknown clock is automatic and leaves the other settings alone", arguments: [
        #""swatch_beats""#, #""""#, "24", "{}",
    ])
    func decodesLeniently(json: String) throws {
        let settings = try JSONDecoder().decode(UserSettings.self, from: Fixtures.data(Self.settingsJSON(clock: json)))
        #expect(settings.clockFormat == .automatic)
        #expect(settings.email == "sean@example.com")
        #expect(settings.entryFillType == .splitTime)
    }

    // MARK: - Formatting

    @Test("the setting overrides the device, and automatic follows it", arguments: [
        (ClockFormat.automatic, twelveHourDevice, "3:05 PM", "3 PM"),
        (.automatic, twentyFourHourDevice, "15:05", "15"),
        (.twelveHour, twelveHourDevice, "3:05 PM", "3 PM"),
        (.twelveHour, twentyFourHourDevice, "3:05 PM", "3 PM"),
        (.twentyFourHour, twelveHourDevice, "15:05", "15"),
        (.twentyFourHour, twentyFourHourDevice, "15:05", "15"),
    ])
    func formats(clock: ClockFormat, device: Locale, time: String, hour: String) {
        let locale = clock.locale(from: device)
        #expect(plain(ClockText.time(Self.afternoon, timeZone: .gmt, locale: locale)) == time)
        #expect(plain(ClockText.hour(15, locale: locale)) == hour)
    }

    @Test("entry rows keep local clock times and overnight markers across a move")
    func entryZones() throws {
        let entries = try JSONDecoder().decode([Entry].self, from: Fixtures.data(Fixtures.travelEntries))
        let zone = try #require(TimeZone(identifier: "America/Los_Angeles"))
        let rows = entries.map { EntryTimeRange(entry: $0, accountZone: zone, locale: Self.twentyFourHourDevice) }
        // New York morning, midnight, a move during an entry, then missing/unknown zones.
        #expect(rows.map(\.clockRange) == ["09:00 – 10:00", "23:00 – 00:00", "01:00 – 02:00", "03:00 – 04:00"])
        #expect(rows.map(\.dayOffset) == [0, 1, 0, 0])
        let first = EntryTimeRange(entry: entries[0], accountZone: zone, locale: Self.twelveHourDevice)
        #expect(plain(first.clockRange) == "9:00 AM – 10:00 AM")
    }

    @Test("midnight and noon are written as each clock writes them")
    func midnightAndNoon() {
        let twelve = ClockFormat.twelveHour.locale(from: Self.twentyFourHourDevice)
        let twentyFour = ClockFormat.twentyFourHour.locale(from: Self.twelveHourDevice)
        #expect(plain(ClockText.hour(0, locale: twelve)) == "12 AM")
        #expect(plain(ClockText.hour(12, locale: twelve)) == "12 PM")
        #expect(ClockText.hour(0, locale: twentyFour) == "00")
        #expect(ClockText.time(Date(timeIntervalSince1970: 0), timeZone: .gmt, locale: twentyFour) == "00:00")
    }

    @Test("only the clock of the device's locale changes")
    func keepsRestOfLocale() {
        let german = Locale(identifier: "de_DE")
        let locale = ClockFormat.twelveHour.locale(from: german)
        #expect(locale.hourCycle == .oneToTwelve)
        #expect(locale.language == german.language)
        #expect(locale.region == german.region)
        #expect(locale.firstDayOfWeek == german.firstDayOfWeek)
        #expect(ClockFormat.automatic.locale(from: german) == german)
    }

    @Test("the suspension notice follows the clock it is given")
    func suspensionNotice() {
        let twelve = plain(APIError.suspensionMessage(until: Self.afternoon, clock: .twelveHour))
        let twentyFour = plain(APIError.suspensionMessage(until: Self.afternoon, clock: .twentyFourHour))
        #expect(twelve.contains("AM") || twelve.contains("PM"))
        #expect(!twentyFour.contains("AM") && !twentyFour.contains("PM"))
    }

    // MARK: - The store

    @Test("a refresh takes the account's clock and remembers it for the next launch")
    func refreshCaches() async {
        let defaults = Self.makeDefaults()
        let store = AccountSettingsStore(defaults: defaults)
        #expect(store.clockFormat == .automatic)

        let settings = await store.refresh(using: Self.client(returning: Self.settingsJSON(clock: #""24_hour""#)))

        #expect(settings?.email == "sean@example.com")
        #expect(store.clockFormat == .twentyFourHour)
        #expect(AccountSettingsStore(defaults: defaults).clockFormat == .twentyFourHour)
        #expect(store.entryFillType == .splitTime)
        #expect(AccountSettingsStore(defaults: defaults).entryFillType == .splitTime)
        #expect(ClockFormat.cached(in: defaults) == .twentyFourHour)
    }

    @Test("a failed read keeps the last known clock")
    func failureKeepsClock() async {
        let store = AccountSettingsStore(defaults: Self.makeDefaults())
        await store.refresh(using: Self.client(returning: Self.settingsJSON(clock: #""12_hour""#)))

        let settings = await store.refresh(using: Self.client { throw URLError(.notConnectedToInternet) })

        #expect(settings == nil)
        #expect(store.clockFormat == .twelveHour)
    }

    @Test("a setting turned back to automatic is followed too")
    func backToAutomatic() async {
        let defaults = Self.makeDefaults()
        let store = AccountSettingsStore(defaults: defaults)
        await store.refresh(using: Self.client(returning: Self.settingsJSON(clock: #""12_hour""#)))
        await store.refresh(using: Self.client(returning: Self.settingsJSON(clock: #""automatic""#)))

        #expect(store.clockFormat == .automatic)
        #expect(AccountSettingsStore(defaults: defaults).clockFormat == .automatic)
    }

    @Test("signing out forgets the clock, and a read still under way can't bring it back")
    func clearOutlivesReads() async {
        let defaults = Self.makeDefaults()
        let store = AccountSettingsStore(defaults: defaults)
        await store.refresh(using: Self.client(returning: Self.settingsJSON(clock: #""24_hour""#)))

        let gate = DispatchSemaphore(value: 0)
        let json = Self.settingsJSON(clock: #""24_hour""#)
        let started = AsyncStream.makeStream(of: Void.self)
        let slow = Self.client {
            started.continuation.finish()
            gate.wait()
            return (.stub(status: 200), Fixtures.data(json))
        }
        let read = Task { await store.refresh(using: slow) }
        for await _ in started.stream {}
        store.clear()
        gate.signal()
        _ = await read.value

        #expect(store.clockFormat == .automatic)
        #expect(store.entryFillType == .endTime)
        #expect(AccountSettingsStore(defaults: defaults).entryFillType == .endTime)
        #expect(AccountSettingsStore(defaults: defaults).clockFormat == .automatic)
    }

    // MARK: - Screens that are already open

    @Test("an open entry form's pickers move to a clock changed meanwhile")
    func openPickersFollow() async throws {
        let store = AccountSettingsStore(defaults: Self.makeDefaults())
        let host = Self.host(ClockHost(store: store) {
            EntryEditorSheet(
                mode: .create,
                draft: .newEntry(previousEnd: Self.afternoon),
                buckets: [],
                tags: [],
                timeZone: .gmt,
                onSave: { _ in ActionOutcome(success: true, message: "") }
            )
        })
        defer { host.isHidden = true }

        for (clock, cycle) in [
            (#""24_hour""#, Locale.HourCycle.zeroToTwentyThree),
            (#""12_hour""#, .oneToTwelve),
        ] {
            await store.refresh(using: Self.client(returning: Self.settingsJSON(clock: clock)))
            try await Self.settle(host)
            let pickers = Self.datePickers(in: host)
            #expect(pickers.count == 2)
            #expect(pickers.allSatisfy { $0.locale?.hourCycle == cycle })
        }
    }

    @Test("text already on screen is redrawn on a clock changed meanwhile")
    func openTextFollows() async throws {
        let store = AccountSettingsStore(defaults: Self.makeDefaults())
        let seen = SeenTexts()
        let host = Self.host(ClockHost(store: store) { ClockProbe(date: Self.afternoon, seen: seen) })
        defer { host.isHidden = true }

        for (clock, expected) in [(#""24_hour""#, "15:05"), (#""12_hour""#, "3:05 PM")] {
            await store.refresh(using: Self.client(returning: Self.settingsJSON(clock: clock)))
            try await Self.settle(host)
            #expect(seen.last.map(plain) == expected)
        }
    }

    @Test("under automatic, both follow a clock changed on the device")
    func openScreenFollowsDevice() async throws {
        let device = Device()
        let seen = SeenTexts()
        let host = Self.host(ClockHost(store: AccountSettingsStore(defaults: Self.makeDefaults()), device: device) {
            VStack {
                ClockProbe(date: Self.afternoon, seen: seen)
                DatePicker("At", selection: .constant(Self.afternoon))
            }
        })
        defer { host.isHidden = true }

        for (locale, expected) in [(Self.twentyFourHourDevice, "15:05"), (Self.twelveHourDevice, "3:05 PM")] {
            device.locale = locale
            try await Self.settle(host)
            #expect(seen.last.map(plain) == expected)
            #expect(Self.datePickers(in: host).allSatisfy { $0.locale?.hourCycle == locale.hourCycle })
        }
    }

    // MARK: - Helpers

    /// The app's own wiring: the store drives the environment below it.
    private struct ClockHost<Content: View>: View {
        let store: AccountSettingsStore
        var device = Device()
        @ViewBuilder var content: Content

        var body: some View {
            content.accountClock(store.clockFormat, device: device.locale)
        }
    }

    @Observable
    final class Device {
        var locale = Locale(identifier: "en_US@hours=h12")
    }

    private final class SeenTexts {
        var last: String?
    }

    private struct ClockProbe: View {
        let date: Date
        let seen: SeenTexts
        @Environment(\.locale) private var locale

        var body: some View {
            let text = ClockText.time(date, timeZone: .gmt, locale: locale)
            seen.last = text
            return Text(text)
        }
    }

    /// Formatters put a narrow no-break space before AM and PM.
    private func plain(_ text: String) -> String {
        text.replacingOccurrences(of: "\u{202F}", with: " ").replacingOccurrences(of: "\u{00A0}", with: " ")
    }

    private static func host(_ view: some View) -> UIWindow {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 393, height: 852))
        window.rootViewController = UIHostingController(rootView: view)
        window.isHidden = false
        window.layoutIfNeeded()
        return window
    }

    private static func settle(_ window: UIWindow) async throws {
        for _ in 0 ..< 10 {
            try await Task.sleep(for: .milliseconds(20))
            window.layoutIfNeeded()
        }
    }

    private static func datePickers(in view: UIView) -> [UIDatePicker] {
        view.subviews.flatMap { ($0 as? UIDatePicker).map { [$0] } ?? datePickers(in: $0) }
    }

    private static func makeDefaults() -> UserDefaults {
        let name = "timehex.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    private static func client(returning json: String) -> APIClient {
        client { (.stub(status: 200), Fixtures.data(json)) }
    }

    private static func client(
        _ respond: @escaping @Sendable () throws -> (HTTPURLResponse, Data)
    ) -> APIClient {
        let token = StubURLProtocol.register { _ in try respond() }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        configuration.httpAdditionalHeaders = [StubURLProtocol.tokenHeader: token]
        return APIClient(
            environment: .custom(URL(string: "https://stub.timehex.test")!),
            session: URLSession(configuration: configuration),
            retryPolicy: .none
        )
    }
}
