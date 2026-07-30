//
//  ReportingStoreTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// The M4 reporting stores: Goals (#81), day detail (#82), history (#83).
@MainActor
@Suite("Reporting stores")
struct ReportingStoreTests {
    private let chicago = TimeZone(identifier: "America/Chicago")!

    /// Answers every reporting read from the shared fixtures.
    private nonisolated static func respond(_ request: URLRequest) -> (HTTPURLResponse, Data) {
        switch request.stubPath {
        case "/api/goal/progress": (.stub(status: 200), Fixtures.data(Fixtures.goalProgress))
        case "/api/composite/percentage": (.stub(status: 200), Fixtures.data(Fixtures.dayPercentage))
        case "/api/composite/day": (.stub(status: 200), Fixtures.data(Fixtures.dayComposite))
        case "/api/entry/summary": (.stub(status: 200), Fixtures.data(Fixtures.todayEntries))
        case "/api/record/days": (.stub(status: 200), Fixtures.data(Fixtures.dayRecords))
        case "/api/entry/heatmap": (.stub(status: 200), Fixtures.data(Fixtures.hourlyHeatmap))
        default: (.stub(status: 404), Data())
        }
    }

    private func stub(
        respond: @escaping @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data) = { request, _ in
            Self.respond(request)
        }
    ) -> StubbedAPI {
        StubbedAPI(respond: respond)
    }

    // MARK: - Goals (#81)

    @Test("the goals tab loads today's per-goal progress and the day percentage")
    func goalsLoad() async {
        let api = stub()
        defer { api.finish() }
        let store = GoalProgressStore(client: api.client, connectivity: StubConnectivity())

        await store.load()

        #expect(store.goals.count == 2)
        #expect(store.dayPercentage == 63.4375)
        #expect(store.metCount == 0)
        #expect(store.hasLoaded)
        #expect(store.loadError == nil)
    }

    @Test("a met goal counts toward the summary line")
    func goalsMetCount() async {
        let api = stub { request, _ in
            guard request.stubPath == "/api/goal/progress" else { return Self.respond(request) }
            let json = Fixtures.goalProgress.replacingOccurrences(of: "\"over\"", with: "\"complete\"")
            return (.stub(status: 200), Fixtures.data(json))
        }
        defer { api.finish() }
        let store = GoalProgressStore(client: api.client, connectivity: StubConnectivity())

        await store.load()

        #expect(store.metCount == 1)
    }

    @Test("a failed reload keeps the goals already on screen")
    func goalsKeepDataOnFailure() async {
        let mode = ResponseMode()
        let api = stub { request, _ in
            if mode.isFailing {
                throw URLError(.notConnectedToInternet)
            }
            return Self.respond(request)
        }
        defer { api.finish() }
        let store = GoalProgressStore(client: api.client, connectivity: StubConnectivity())

        await store.load()
        mode.startFailing()
        await store.load()

        #expect(store.goals.count == 2)
        #expect(store.isOffline)
    }

    // MARK: - Day detail (#82)

    @Test("the day screen asks both endpoints for the day it was given")
    func dayDetailLoad() async {
        let api = stub()
        defer { api.finish() }
        let store = DayDetailStore(dayKey: "2026-07-14", client: api.client, connectivity: StubConnectivity())

        await store.load()

        #expect(store.composite.dayPercentage == 50)
        #expect(store.composite.bucketTotals.count == 2)
        #expect(store.entries.count == 2)
        #expect(store.isEmpty == false)

        let dates = api.requests.compactMap {
            URLComponents(url: $0.url!, resolvingAgainstBaseURL: false)?
                .queryItems?.first { $0.name == "date" }?.value
        }
        #expect(dates == ["2026-07-14", "2026-07-14"])
    }

    @Test("a null composite is an empty day, not an error")
    func dayDetailNullComposite() async {
        let api = stub { request, _ in
            switch request.stubPath {
            case "/api/composite/day": (.stub(status: 200), Fixtures.data("null"))
            case "/api/entry/summary": (.stub(status: 200), Fixtures.data("[]"))
            default: Self.respond(request)
            }
        }
        defer { api.finish() }
        let store = DayDetailStore(dayKey: "not-a-date", client: api.client, connectivity: StubConnectivity())

        await store.load()

        #expect(store.loadError == nil)
        #expect(store.isEmpty)
    }

    // MARK: - History (#83)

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
            guard request.stubPath == "/api/record/days" else { return Self.respond(request) }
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
            guard request.stubPath == "/api/record/days" else { return Self.respond(request) }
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
            return Self.respond(request)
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
