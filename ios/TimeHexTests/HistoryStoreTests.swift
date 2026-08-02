//
//  HistoryStoreTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// The History tab's store (#83), split out of `ReportingStoreTests` because
/// that suite had grown past what one type is meant to hold.
@MainActor
@Suite("History store")
struct HistoryStoreTests {
    private let chicago = TimeZone(identifier: "America/Chicago")!

    private func stub(
        respond: @escaping @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data) = { request, _ in
            ReportingStub.read(request)
        }
    ) -> StubbedAPI {
        StubbedAPI(respond: respond)
    }

    @Test("a month's records are keyed back onto the days that were requested")
    func historyKeysRecordsByDay() async {
        let api = stub()
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            // A Tuesday, so the grid starts on the preceding Sunday, June 28.
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.load()

        let days = store.gridDays
        #expect(days.count % 7 == 0)

        // The response has no dates of its own: element N is day N of the grid.
        let boundary = store.dayBoundary
        #expect(store.record(for: days[0])?.totalPercentage == 100)
        #expect(store.record(for: days[1])?.totalPercentage == 41.66)
        #expect(store.record(for: days[2])?.totalPercentage == nil)
        // The fixture is three days long; the rest of the grid stays unfilled
        // rather than being shifted onto the wrong dates.
        #expect(store.record(for: days[3]) == nil)
        #expect(boundary.dayKey(for: days[0]) == "2026-06-28")
    }

    @Test("the requested range covers the whole grid, neighbouring months included")
    func historyRequestsWholeGrid() async throws {
        let api = stub()
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.load()

        // July 2026 starts on a Wednesday, so the grid runs June 28 – August 1:
        // three leading days plus 31, padded to five whole weeks.
        let query = try URLComponents(url: #require(api.requests[0].url), resolvingAgainstBaseURL: false)?.queryItems
        #expect(query?.first { $0.name == "startDate" }?.value == "2026-06-28")
        #expect(query?.first { $0.name == "endDate" }?.value == "2026-08-01")
        #expect(store.gridDays.count == 35)
    }

    @Test("the average covers only days of the displayed month")
    func historyAverage() async {
        // 35 cells: June 28–30, all of July, then August 1. The neighbouring
        // months are given a wildly different percentage so including them
        // would be obvious in the result.
        let records = (0 ..< 35).map { index in
            let percentage = (3 ... 33).contains(index) ? 60.0 : 0.0
            return "{ \"totalPercentage\": \(percentage), \"goalStatuses\": [] }"
        }
        let api = stub { request, _ in
            guard request.stubPath == "/api/record/days" else { return ReportingStub.read(request) }
            return (.stub(status: 200), Fixtures.data("[\(records.joined(separator: ","))]"))
        }
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.load()

        #expect(store.averagePercentage == 60)
    }

    @Test("a month with nothing recorded has no average to show")
    func historyAverageWithoutData() async {
        let api = stub { request, _ in
            guard request.stubPath == "/api/record/days" else { return ReportingStub.read(request) }
            let empty = Array(repeating: "{ \"totalPercentage\": null, \"goalStatuses\": [] }", count: 35)
            return (.stub(status: 200), Fixtures.data("[\(empty.joined(separator: ","))]"))
        }
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.load()

        #expect(store.averagePercentage == nil)
    }

    @Test("moving to another month refetches and drops the old heatmap")
    func historyMonthChange() async {
        let api = stub()
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.load()
        await store.loadHeatmap()
        #expect(store.heatmap != nil)

        await store.showMonth(offsetBy: -1)

        #expect(store.heatmap == nil)
        #expect(store.dayBoundary.dayKey(for: store.month) == "2026-06-01")
    }

    @Test("a catalog change re-reads the month and refreshes a loaded heatmap")
    func historyReloadAfterCatalogChange() async {
        let api = stub()
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.load()
        await store.loadHeatmap()

        // A goal override rewrites a past day's percentage and a permanent
        // bucket delete removes its entries from every day, so both reads are
        // stale — including the heatmap, which `loadHeatmap` alone would refuse
        // to refetch.
        await store.reload()

        #expect(api.requests.filter { $0.stubPath == "/api/record/days" }.count == 2)
        #expect(api.requests.filter { $0.stubPath == "/api/entry/heatmap" }.count == 2)
        #expect(store.heatmap != nil)
    }

    @Test("a catalog change doesn't fetch a heatmap the user never opened")
    func historyReloadSkipsUnopenedHeatmap() async {
        let api = stub()
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.load()
        await store.reload()

        #expect(api.requests.filter { $0.stubPath == "/api/entry/heatmap" }.isEmpty)
    }

    @Test("the heatmap is fetched once, not on every expand")
    func heatmapFetchedOnce() async {
        let api = stub()
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.loadHeatmap()
        await store.loadHeatmap()

        #expect(api.requests.filter { $0.stubPath == "/api/entry/heatmap" }.count == 1)
    }

    @Test("the heatmap range is the month itself, not the padded grid")
    func heatmapRange() async throws {
        let api = stub()
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.loadHeatmap()

        let query = try URLComponents(url: #require(api.requests[0].url), resolvingAgainstBaseURL: false)?.queryItems
        #expect(query?.first { $0.name == "startDate" }?.value == "2026-07-01")
        #expect(query?.first { $0.name == "endDate" }?.value == "2026-07-31")
    }

    @Test("a failed month load keeps the previous month's cells on screen")
    func historyKeepsDataOnFailure() async {
        let mode = ResponseMode()
        let api = stub { request, _ in
            if mode.isFailing {
                throw URLError(.notConnectedToInternet)
            }
            return ReportingStub.read(request)
        }
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.load()
        mode.startFailing()
        await store.showMonth(offsetBy: 1)

        #expect(store.records.isEmpty == false)
        #expect(store.isOffline)
    }
}
