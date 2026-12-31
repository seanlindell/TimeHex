//
//  WatchStoreTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

@MainActor
@Suite("Watch stores")
struct WatchStoreTests {
    private let defaults = UserDefaults(suiteName: "timehex.tests.\(UUID().uuidString)")!

    // MARK: - Timer

    private func timer(_ api: StubbedAPI, onFlowChanged: @escaping () -> Void = {}) -> WatchTimerStore {
        WatchTimerStore(client: api.client, recents: BucketRecents(defaults: defaults), onFlowChanged: onFlowChanged)
    }

    @Test("the timer and the buckets load, without the running bucket among the choices")
    func timerLoads() async {
        let api = StubbedAPI { request, _ in TrackingStub.read(request, flowJSON: TrackingStub.runningFlow(bucketId: 1)) }
        defer { api.finish() }
        let store = timer(api)

        await store.refresh()

        #expect(store.hasLoaded)
        #expect(store.loadError == nil)
        #expect(store.flow.timeBucketId == 1)
        #expect(store.buckets.contains { $0.id == 1 })
        #expect(!store.choices.isEmpty)
        #expect(!store.choices.contains { $0.id == 1 })
    }

    @Test("starting a bucket posts it, puts it first next time and tells the iPhone")
    func timerStarts() async throws {
        let api = StubbedAPI { request, _ in TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle) }
        defer { api.finish() }
        var told = 0
        let store = timer(api) { told += 1 }
        await store.refresh()
        let bucket = try #require(store.choices.last)

        await store.start(bucket)

        let request = try #require(api.requests.first { $0.stubPath == "/api/flow/new" })
        #expect(request.jsonBody?["timeBucketId"] as? Int == bucket.id)
        #expect(store.choices.first == bucket)
        #expect(store.actionError == nil)
        #expect(told == 1)
    }

    @Test("a confirmed stop takes the timer down even when the next read fails")
    func timerStops() async {
        let mode = ResponseMode()
        let api = StubbedAPI { request, _ in
            if request.stubPath == "/api/flow/stop" {
                mode.startFailing()
                return (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
            }
            if mode.isFailing {
                throw URLError(.notConnectedToInternet)
            }
            return TrackingStub.read(request, flowJSON: TrackingStub.runningFlow())
        }
        defer { api.finish() }
        let store = timer(api)
        await store.refresh()

        await store.stop()

        #expect(!store.flow.isRunning)
        #expect(store.changeCount == 1)
        #expect(store.loadError?.isOffline == true)
    }

    @Test("a refused stop says why and reads the timer again")
    func timerRefusal() async {
        let api = StubbedAPI { request, _ in
            request.stubPath == "/api/flow/stop"
                ? TrackingStub.rejection("Nothing to stop")
                : TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { api.finish() }
        var told = 0
        let store = timer(api) { told += 1 }

        await store.stop()

        #expect(store.actionError == "Nothing to stop")
        #expect(store.changeCount == 0)
        #expect(told == 0)
        #expect(store.hasLoaded)
    }

    @Test("a failed read keeps what is on screen")
    func timerKeepsLastReading() async {
        let mode = ResponseMode()
        let api = StubbedAPI { request, _ in
            if mode.isFailing {
                throw URLError(.notConnectedToInternet)
            }
            return TrackingStub.read(request, flowJSON: TrackingStub.runningFlow())
        }
        defer { api.finish() }
        let store = timer(api)
        await store.refresh()
        mode.startFailing()

        await store.refresh()

        #expect(store.flow.isRunning)
        #expect(!store.buckets.isEmpty)
        #expect(store.loadError?.isOffline == true)
    }

    @Test("a server that no longer works with this app is reported")
    func timerVersionMismatch() async {
        let api = StubbedAPI { request, _ in
            request.stubPath == "/api/version"
                ? (.stub(status: 200), Data(#"{"ApiVersion":99,"MinimumClientApiVersion":99}"#.utf8))
                : TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { api.finish() }
        let store = timer(api)

        await store.refresh()

        #expect(store.versionMismatch == .appTooOld)
    }

    // MARK: - Day

    /// 03:00 UTC on December 30 is still the 29th in Chicago.
    private let lateEvening = Date(timeIntervalSince1970: 1_798_599_600)

    private nonisolated static func answer(_ request: URLRequest) -> (HTTPURLResponse, Data) {
        switch request.stubPath {
        case "/api/user/timezone":
            (.stub(status: 200), Data(#"{"TimezoneId":1,"TimezoneName":"America/Chicago"}"#.utf8))
        case "/api/user/settings":
            (.stub(status: 200), Fixtures.data(Fixtures.settings))
        default:
            ReportingStub.read(request)
        }
    }

    private func days(_ api: StubbedAPI) -> [String] {
        api.requests.filter { $0.stubPath == "/api/entry/summary" }.compactMap {
            URLComponents(url: $0.url!, resolvingAgainstBaseURL: false)?.queryItems?.first?.value
        }
    }

    @Test("a first launch reads today in the account's timezone, with the running timer in the goals")
    func dayLoadsToday() async throws {
        let api = StubbedAPI { request, _ in Self.answer(request) }
        defer { api.finish() }
        let store = WatchDayStore(client: api.client, defaults: defaults) { lateEvening }

        await store.load()

        #expect(days(api) == ["2026-12-29"])
        #expect(store.isToday)
        #expect(store.title(locale: Locale(identifier: "en_US")) == "Today")
        let report = try #require(store.report)
        #expect(!report.entries.isEmpty)
        #expect(report.goals.count == 2)
        #expect(api.requests.contains { $0.stubPath == "/api/goal/progress" })

        let relaunched = WatchDayStore(client: api.client, defaults: defaults) { lateEvening }
        #expect(relaunched.dayKey == "2026-12-29")
    }

    @Test("an earlier day comes from that day's report, and today is the last one")
    func daySteps() async {
        let api = StubbedAPI { request, _ in Self.answer(request) }
        defer { api.finish() }
        defaults.set("America/Chicago", forKey: "timehex.watch.accountTimezone")
        let store = WatchDayStore(client: api.client, defaults: defaults) { lateEvening }
        let english = Locale(identifier: "en_US")

        store.step(by: -1)
        #expect(store.title(locale: english) == "Yesterday")
        store.step(by: -1)
        #expect(store.dayKey == "2026-12-27")
        #expect(store.title(locale: english) == "Sun, Dec 27")
        #expect(store.report == nil)

        await store.load()
        #expect(days(api) == ["2026-12-27"])
        #expect(!api.requests.contains { $0.stubPath == "/api/goal/progress" })
        #expect(store.report?.percentage != nil)

        store.step(by: 2)
        #expect(store.isToday)
        store.step(by: 1)
        #expect(store.dayKey == "2026-12-29")
    }

    @Test("a screen left on today moves on at midnight")
    func dayCrossesMidnight() async {
        let api = StubbedAPI { request, _ in Self.answer(request) }
        defer { api.finish() }
        var now = lateEvening
        let store = WatchDayStore(client: api.client, defaults: defaults) { now }
        await store.load()

        now = lateEvening.addingTimeInterval(4 * 3600)
        await store.load()

        #expect(store.dayKey == "2026-12-30")
        #expect(days(api) == ["2026-12-29", "2026-12-30"])
    }

    @Test("a day that can't be read says so, and keeps an earlier reading")
    func dayFailure() async {
        let mode = ResponseMode()
        let api = StubbedAPI { request, _ in
            if mode.isFailing {
                throw URLError(.notConnectedToInternet)
            }
            return Self.answer(request)
        }
        defer { api.finish() }
        let store = WatchDayStore(client: api.client, defaults: defaults) { lateEvening }
        await store.load()
        mode.startFailing()

        await store.load()
        #expect(store.report != nil)
        #expect(store.loadError?.isOffline == true)

        store.step(by: -1)
        #expect(store.loadError == nil)
        await store.load()
        #expect(store.report == nil)
        #expect(store.loadError?.isOffline == true)
    }
}
