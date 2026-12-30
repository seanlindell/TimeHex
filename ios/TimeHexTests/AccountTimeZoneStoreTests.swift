//
//  AccountTimeZoneStoreTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #74 acceptance: the mismatch prompt appears once and can update the account.
@Suite("Account timezone store")
@MainActor
struct AccountTimeZoneStoreTests {
    /// Each test gets its own defaults suite so nothing leaks between them.
    private func makeDefaults() -> UserDefaults {
        let name = "timehex.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    private func makeStore(
        defaults: UserDefaults,
        device: String = "Asia/Tokyo"
    ) -> AccountTimeZoneStore {
        AccountTimeZoneStore(
            defaults: defaults,
            deviceTimeZoneProvider: { TimeZone(identifier: device)! }
        )
    }

    @Test("falls back to the device zone before anything is cached")
    func fallsBackToDevice() {
        let store = makeStore(defaults: makeDefaults())

        #expect(store.accountTimeZoneName == nil)
        #expect(store.timeZone.identifier == "Asia/Tokyo")
        // Nothing to disagree with yet, so no prompt.
        #expect(store.hasMismatch == false)
    }

    @Test("a cached zone survives a cold launch")
    func cachesAcrossLaunches() async {
        let defaults = makeDefaults()
        let first = makeStore(defaults: defaults)
        await first.refresh(using: Self.client(returning: Fixtures.userTimezone))

        #expect(first.accountTimeZoneName == "America/Chicago")

        // A fresh instance reads the cache without any network call, so the
        // first frame after launch already uses the right day boundaries.
        let second = makeStore(defaults: defaults)
        #expect(second.timeZone.identifier == "America/Chicago")
    }

    @Test("an unknown IANA name falls back rather than crashing")
    func unknownZoneFallsBack() async {
        let defaults = makeDefaults()
        let store = makeStore(defaults: defaults)

        await store.refresh(using: Self.client(returning: #"{"TimezoneId": 1, "TimezoneName": "Mars/Olympus_Mons"}"#))

        #expect(store.accountTimeZoneName == "Mars/Olympus_Mons")
        #expect(store.timeZone.identifier == "Asia/Tokyo")
    }

    @Test("a mismatch raises the prompt")
    func raisesPrompt() async {
        let store = makeStore(defaults: makeDefaults(), device: "Asia/Tokyo")

        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))

        #expect(store.hasMismatch)
        #expect(store.isPromptingForMismatch)
    }

    @Test("matching zones never prompt")
    func noPromptWhenMatching() async {
        let store = makeStore(defaults: makeDefaults(), device: "America/Chicago")

        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))

        #expect(store.hasMismatch == false)
        #expect(store.isPromptingForMismatch == false)
    }

    @Test("aliases for the device timezone never prompt", arguments: [
        ("Asia/Calcutta", "Asia/Kolkata"),
        ("Europe/Kiev", "Europe/Kyiv"),
        ("Africa/Asmera", "Africa/Asmara"),
        ("America/Coral_Harbour", "America/Atikokan"),
        ("Pacific/Truk", "Pacific/Chuuk"),
        ("Pacific/Ponape", "Pacific/Pohnpei"),
        ("UTC", "GMT"),
        ("Etc/GMT", "GMT"),
    ])
    func equivalentZonesDoNotPrompt(saved: String, device: String) async {
        let store = makeStore(defaults: makeDefaults(), device: device)
        let response = #"{"TimezoneId": 1, "TimezoneName": "\#(saved)"}"#
        await store.refresh(using: Self.client(returning: response))

        #expect(!store.hasMismatch)
        #expect(!store.isPromptingForMismatch)
    }

    @Test("a previously dismissed alias stays dismissed")
    func dismissAliasIsRemembered() async {
        let defaults = makeDefaults()
        defaults.set("Asia/Calcutta", forKey: "timehex.dismissedTimezone")
        let store = makeStore(defaults: defaults, device: "Asia/Kolkata")

        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))

        #expect(store.hasMismatch)
        #expect(!store.isPromptingForMismatch)
    }

    @Test("declining silences the prompt for that device zone only")
    func dismissIsRemembered() async {
        let defaults = makeDefaults()
        let store = makeStore(defaults: defaults, device: "Asia/Tokyo")
        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))

        store.dismissMismatch()
        #expect(store.isPromptingForMismatch == false)

        // Same device zone on the next launch: still quiet.
        let relaunched = makeStore(defaults: defaults, device: "Asia/Tokyo")
        await relaunched.refresh(using: Self.client(returning: Fixtures.userTimezone))
        #expect(relaunched.isPromptingForMismatch == false)

        // Moved somewhere new: ask again.
        let moved = makeStore(defaults: defaults, device: "Europe/Berlin")
        await moved.refresh(using: Self.client(returning: Fixtures.userTimezone))
        #expect(moved.isPromptingForMismatch)
    }

    @Test("accepting updates the account and stops prompting")
    func adoptDeviceTimeZone() async {
        let store = makeStore(defaults: makeDefaults(), device: "Asia/Tokyo")
        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))

        let updated = await store.adoptDeviceTimeZone(using: Self.client(returning: Fixtures.actionResultNull))

        #expect(updated)
        #expect(store.accountTimeZoneName == "Asia/Tokyo")
        #expect(store.isPromptingForMismatch == false)
        #expect(store.hasMismatch == false)
        // Day math follows immediately, with no app reload.
        #expect(store.dayBoundary.timeZone.identifier == "Asia/Tokyo")
    }

    @Test("a rejected update leaves the saved zone alone")
    func failedUpdateKeepsZone() async {
        let store = makeStore(defaults: makeDefaults(), device: "Asia/Tokyo")
        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))

        let failure = #"{"Success": false, "Message": "A timezone name is required", "ResponseObject": null}"#
        let updated = await store.adoptDeviceTimeZone(using: Self.client(returning: failure))

        #expect(updated == false)
        #expect(store.accountTimeZoneName == "America/Chicago")
    }

    @Test("a zone picked in Settings is saved, and doesn't bring the prompt up")
    func updateToAnotherZone() async throws {
        let defaults = makeDefaults()
        let store = makeStore(defaults: defaults, device: "Asia/Tokyo")
        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))
        let api = StubbedAPI { _, _ in (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull)) }
        defer { api.finish() }

        #expect(await store.update(to: "Europe/Berlin", using: api.client).success)

        #expect(try #require(api.requests.last).jsonBody?["timezoneName"] as? String == "Europe/Berlin")
        #expect(store.timeZone.identifier == "Europe/Berlin")
        #expect(store.updatingTo == nil)
        store.evaluateMismatch()
        #expect(store.hasMismatch)
        #expect(!store.isPromptingForMismatch)
    }

    @Test("a refused zone says why and keeps the saved one")
    func refusedUpdate() async {
        let store = makeStore(defaults: makeDefaults())
        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))
        let refusal = #"{"Success": false, "Message": "Unknown timezone: Mars/Base", "ResponseObject": null}"#

        let outcome = await store.update(to: "Mars/Base", using: Self.client(returning: refusal))

        #expect(outcome.message == "Unknown timezone: Mars/Base")
        #expect(store.accountTimeZoneName == "America/Chicago")
    }

    @Test("a zone with several names is offered once, under the saved name if that is one of them")
    func selectableZones() async {
        let options = ["Asia/Calcutta", "Asia/Kolkata", "Asia/Tokyo", "Europe/Kiev", "Europe/Kyiv"]
            .enumerated().map { TimezoneOption(id: $0.offset, name: $0.element) }
        let store = makeStore(defaults: makeDefaults())
        #expect(store.selectable(options).map(\.name) == ["Asia/Kolkata", "Asia/Tokyo", "Europe/Kyiv"])

        await store.refresh(using: Self.client(returning: #"{"TimezoneId": 1, "TimezoneName": "Asia/Calcutta"}"#))
        #expect(store.selectable(options).map(\.name) == ["Asia/Calcutta", "Asia/Tokyo", "Europe/Kyiv"])
    }

    @Test("the search ignores case and takes a space for an underscore", arguments: [
        ("new york", ["America/New_York"]), ("New_Y", ["America/New_York"]), ("america", ["America/New_York", "America/Lima"]),
        ("  ", ["America/New_York", "America/Lima", "Asia/Tokyo"]), ("mars", []),
    ])
    func search(query: String, expected: [String]) {
        let options = ["America/New_York", "America/Lima", "Asia/Tokyo"]
            .enumerated().map { TimezoneOption(id: $0.offset, name: $0.element) }
        #expect(TimezonePickerView.matches(options, query: query).map(\.name) == expected)
    }

    @Test("a failed refresh keeps the cached zone instead of reverting to device")
    func refreshFailureKeepsCache() async {
        let defaults = makeDefaults()
        let store = makeStore(defaults: defaults)
        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))

        await store.refresh(using: Self.client(throwing: URLError(.notConnectedToInternet)))

        #expect(store.accountTimeZoneName == "America/Chicago")
    }

    @Test("an account with no timezone set still evaluates the prompt")
    func nullTimezoneStillEvaluates() async {
        let store = makeStore(defaults: makeDefaults())

        await store.refresh(using: Self.client(returning: Fixtures.userTimezoneUnset))

        // Nothing saved server-side means nothing to disagree with.
        #expect(store.accountTimeZoneName == nil)
        #expect(store.isPromptingForMismatch == false)
    }

    @Test("signing out clears cached timezone state")
    func clearOnSignOut() async {
        let defaults = makeDefaults()
        let store = makeStore(defaults: defaults)
        await store.refresh(using: Self.client(returning: Fixtures.userTimezone))

        store.clear()

        #expect(store.accountTimeZoneName == nil)
        // The next account on this device must not inherit these boundaries.
        #expect(makeStore(defaults: defaults).accountTimeZoneName == nil)
    }

    // MARK: - Helpers

    private static func client(returning json: String) -> APIClient {
        client { (.stub(status: 200), Fixtures.data(json)) }
    }

    private static func client(throwing error: any Error) -> APIClient {
        client { throw error }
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
