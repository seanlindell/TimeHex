//
//  ReportingStoreTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Answers every reporting read from the shared fixtures.
///
/// Shared by `ReportingStoreTests` and `HistoryStoreTests`, which read the same
/// endpoints from opposite ends of the tab.
nonisolated enum ReportingStub {
    static func read(_ request: URLRequest) -> (HTTPURLResponse, Data) {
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
}

/// The M4 reporting stores: Goals (#81) and day detail (#82). History (#83)
/// lives in `HistoryStoreTests`.
@MainActor
@Suite("Reporting stores")
struct ReportingStoreTests {
    private let chicago = TimeZone(identifier: "America/Chicago")!

    private func stub(
        respond: @escaping @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data) = { request, _ in
            ReportingStub.read(request)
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
            guard request.stubPath == "/api/goal/progress" else { return ReportingStub.read(request) }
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
            return ReportingStub.read(request)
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
            default: ReportingStub.read(request)
            }
        }
        defer { api.finish() }
        let store = DayDetailStore(dayKey: "not-a-date", client: api.client, connectivity: StubConnectivity())

        await store.load()

        #expect(store.loadError == nil)
        #expect(store.isEmpty)
    }
}
