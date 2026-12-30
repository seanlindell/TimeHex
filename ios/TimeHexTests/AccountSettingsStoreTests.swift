//
//  AccountSettingsStoreTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Changing the account's settings from the app (#384).
@Suite("Saving account settings")
@MainActor
struct AccountSettingsStoreTests {
    private nonisolated static let stored = Fixtures.settings
        .replacingOccurrences(of: "{\n", with: "{\n  \"ClockFormat\": \"12_hour\",\n")
    private nonisolated static let saved =
        #"{"Success":true,"Message":"Settings updated","ResponseObject":{"PendingEmail":null}}"#

    /// `answer` is what the save gets; every read gets `stored`.
    private func api(answer: @escaping @Sendable () throws -> (HTTPURLResponse, Data)) -> StubbedAPI {
        StubbedAPI { request, _ in
            request.httpMethod == "POST" ? try answer() : (.stub(status: 200), Fixtures.data(Self.stored))
        }
    }

    private func loadedStore(_ api: StubbedAPI, defaults: UserDefaults? = nil) async -> AccountSettingsStore {
        let store = AccountSettingsStore(defaults: defaults ?? Self.makeDefaults())
        await store.refresh(using: api.client)
        return store
    }

    private static func makeDefaults() -> UserDefaults {
        UserDefaults(suiteName: "timehex.tests.\(UUID().uuidString)")!
    }

    /// Kept apart from an unknown clock because a server without the setting can't save it.
    @Test("a missing clock is none", arguments: ["", "  \"ClockFormat\": null,\n"])
    func decodesMissingClock(field: String) throws {
        let json = Fixtures.settings.replacingOccurrences(of: "{\n", with: "{\n" + field)
        let settings = try JSONDecoder().decode(UserSettings.self, from: Fixtures.data(json))
        #expect(settings.clockFormat == nil)
        #expect(settings.email == "sean@example.com")
    }

    @Test("a save sends partial and only the field that changed", arguments: [
        (UserSettings.Change.clockFormat(.twentyFourHour), "clockFormat", "24_hour"),
        (.entryFillType(.startTime), "entryFillType", "start_time"),
        (.username("Robin"), "username", "Robin"),
    ])
    func sendsOnlyTheChange(change: UserSettings.Change, key: String, value: String) async throws {
        let api = api { (.stub(status: 200), Data(Self.saved.utf8)) }
        defer { api.finish() }
        let store = await loadedStore(api)
        let before = try #require(store.settings)

        #expect(await store.save(change, using: api.client).success)

        let request = try #require(api.requests.last)
        #expect(request.stubPath == "/api/user/settings")
        let body = try #require(request.jsonBody)
        #expect(Set(body.keys) == ["partial", key])
        #expect(body["partial"] as? Bool == true)
        #expect(body[key] as? String == value)
        #expect(store.settings == before.applying(change))
        #expect(store.settings != before)
        #expect(store.saving == nil)
    }

    @Test("a saved clock is followed at once and remembered for the next launch")
    func savedClockIsFollowed() async {
        let api = api { (.stub(status: 200), Data(Self.saved.utf8)) }
        defer { api.finish() }
        let defaults = Self.makeDefaults()
        let store = await loadedStore(api, defaults: defaults)

        _ = await store.save(.clockFormat(.twentyFourHour), using: api.client)

        #expect(store.clockFormat == .twentyFourHour)
        #expect(ClockFormat.cached(in: defaults) == .twentyFourHour)
    }

    @Test("a saved day ownership counts today at once and is remembered for the next launch")
    func savedOwnershipIsFollowed() async {
        let api = api { (.stub(status: 200), Data(Self.saved.utf8)) }
        defer { api.finish() }
        let defaults = Self.makeDefaults()
        let store = await loadedStore(api, defaults: defaults)

        _ = await store.save(.entryFillType(.startTime), using: api.client)

        #expect(store.entryFillType == .startTime)
        #expect(AccountSettingsStore(defaults: defaults).entryFillType == .startTime)
    }

    @Test("a refused save says why and goes back to the stored value")
    func refusal() async {
        let api = api { TrackingStub.rejection("Unknown clock format") }
        defer { api.finish() }
        let store = await loadedStore(api)

        let outcome = await store.save(.clockFormat(.twentyFourHour), using: api.client)

        #expect(!outcome.success)
        #expect(outcome.message == "Unknown clock format")
        #expect(store.shown?.clockFormat == .twelveHour)
        #expect(store.clockFormat == .twelveHour)
    }

    @Test("a save that can't be sent says why and goes back to the stored value")
    func offline() async {
        let api = api { throw URLError(.notConnectedToInternet) }
        defer { api.finish() }
        let store = await loadedStore(api)

        let outcome = await store.save(.username("Robin"), using: api.client)

        #expect(outcome.message == APIError.transport(code: .notConnectedToInternet).userMessage)
        #expect(store.shown?.username == "sean")
    }

    @Test("a save whose answer was lost counts when the server has it")
    func lostAnswer() async {
        let api = StubbedAPI { request, attempt in
            if request.httpMethod == "POST" {
                throw URLError(.networkConnectionLost)
            }
            let json = attempt == 0 ? Self.stored : Self.stored.replacingOccurrences(of: "12_hour", with: "24_hour")
            return (.stub(status: 200), Fixtures.data(json))
        }
        defer { api.finish() }
        let store = await loadedStore(api)

        #expect(await store.save(.clockFormat(.twentyFourHour), using: api.client).success)
        #expect(store.clockFormat == .twentyFourHour)
    }

    @Test("the choice shows while it is being saved, and a read from before it can't undo it")
    func overlappingRead() async {
        let saveGate = DispatchSemaphore(value: 0)
        let readGate = DispatchSemaphore(value: 0)
        let api = StubbedAPI(concurrent: true) { request, attempt in
            if request.httpMethod == "POST" {
                saveGate.wait()
                return (.stub(status: 200), Data(Self.saved.utf8))
            }
            if attempt > 0 {
                readGate.wait()
            }
            return (.stub(status: 200), Fixtures.data(Self.stored))
        }
        defer { api.finish() }
        let store = await loadedStore(api)

        let read = Task { await store.refresh(using: api.client) }
        while api.requestCount < 2 {
            await Task.yield()
        }
        let save = Task { await store.save(.clockFormat(.twentyFourHour), using: api.client) }
        while store.saving == nil {
            await Task.yield()
        }
        #expect(store.shown?.clockFormat == .twentyFourHour)
        #expect(store.settings?.clockFormat == .twelveHour)

        saveGate.signal()
        #expect(await save.value.success)
        readGate.signal()
        _ = await read.value
        #expect(store.settings?.clockFormat == .twentyFourHour)
    }

    @Test("a save that outlives a sign-out leaves the next account alone")
    func signOutDuringSave() async {
        let gate = DispatchSemaphore(value: 0)
        let api = api {
            gate.wait()
            return (.stub(status: 200), Data(Self.saved.utf8))
        }
        defer { api.finish() }
        let store = await loadedStore(api)

        let save = Task { await store.save(.clockFormat(.twentyFourHour), using: api.client) }
        while store.saving == nil {
            await Task.yield()
        }
        store.clear()
        gate.signal()
        _ = await save.value

        #expect(store.settings == nil)
        #expect(store.clockFormat == .automatic)
    }

    @Test("a failed first read is told apart from one under way")
    func failedRead() async {
        let api = StubbedAPI { _, attempt in
            if attempt == 0 {
                throw URLError(.timedOut)
            }
            return (.stub(status: 200), Fixtures.data(Self.stored))
        }
        defer { api.finish() }
        let store = AccountSettingsStore(defaults: Self.makeDefaults())
        #expect(!store.lastReadFailed)
        await store.refresh(using: api.client)
        #expect(store.lastReadFailed)
        await store.refresh(using: api.client)
        #expect(!store.lastReadFailed)
        #expect(store.settings != nil)
    }
}
