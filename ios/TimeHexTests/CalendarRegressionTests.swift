import Foundation
@testable import TimeHex
import XCTest

@MainActor
final class CalendarRegressionTests: XCTestCase {
    func testPercentageRespectsDecimalSeparatorAndPercentPosition() {
        let german = CompletionGradient.text(8.7654, locale: Locale(identifier: "de_DE"))
        XCTAssertTrue(german.hasPrefix("8,77"))
        XCTAssertTrue(german.hasSuffix("%"))
        XCTAssertEqual(CompletionGradient.text(8.7654, locale: Locale(identifier: "tr_TR")), "%8,77")
    }

    func testAccountDatesIgnoreDeviceCalendar() {
        let boundary = DayBoundary(timeZone: .gmt)
        var style = Date.FormatStyle(date: .abbreviated, time: .omitted)
        style.calendar = Calendar(identifier: .buddhist)
        XCTAssertEqual(boundary.accountStyle(style).calendar.identifier, .gregorian)
    }

    func testFailedAdoptionCanPromptAgain() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        defaults.suite.set("Asia/Tokyo", forKey: "timehex.accountTimezone")
        let store = AccountTimeZoneStore(defaults: defaults.suite) { .gmt }
        store.evaluateMismatch()
        let api = StubbedAPI { _, _ in TrackingStub.rejection("Failed") }
        defer { api.finish() }
        store.closePrompt()
        await store.adoptDeviceTimeZone(using: api.client)
        store.evaluateMismatch()
        XCTAssertTrue(store.isPromptingForMismatch)
    }

    func testCancelledHeatmapReadCanResumeWithoutAnError() async {
        let api = StubbedAPI { request, attempt in
            if attempt == 0 {
                throw URLError(.cancelled)
            }
            return ReportingStub.read(request)
        }
        defer { api.finish() }
        let store = HistoryStore(client: api.client, connectivity: StubConnectivity(), timeZone: .gmt)
        await store.loadHeatmap()
        XCTAssertFalse(store.heatmapFailed)
        XCTAssertFalse(store.isLoadingHeatmap)
        await store.loadHeatmap()
        XCTAssertNotNil(store.heatmap)
    }

    func testReturningToHistoryCoalescesTrackChanges() async {
        let api = StubbedAPI { request, _ in ReportingStub.read(request) }
        defer { api.finish() }
        let store = HistoryStore(client: api.client, connectivity: StubConnectivity(), timeZone: .gmt)
        await store.loadIfNeeded(trackingRevision: 0)
        await store.loadHeatmap()
        await store.loadIfNeeded(trackingRevision: 0)
        XCTAssertEqual(api.requestCount, 2)

        // Three changes on Track while History was hidden need only one refresh.
        await store.loadIfNeeded(trackingRevision: 3)
        await store.loadIfNeeded(trackingRevision: 3)
        XCTAssertEqual(api.requests.filter { $0.stubPath == "/api/record/days" }.count, 2)
        XCTAssertEqual(api.requests.filter { $0.stubPath == "/api/entry/heatmap" }.count, 2)
    }

    func testHeatmapFailureAllowsRetry() async {
        let api = StubbedAPI { _, _ in (.stub(status: 500), Data()) }
        defer { api.finish() }
        let store = HistoryStore(client: api.client, connectivity: StubConnectivity(), timeZone: .gmt)
        await store.loadHeatmap()
        XCTAssertTrue(store.heatmapFailed)
        XCTAssertFalse(store.isLoadingHeatmap)
    }

    func testForegroundDefersHiddenHistoryUntilNextVisit() async {
        let api = StubbedAPI { request, _ in ReportingStub.read(request) }
        defer { api.finish() }
        let store = HistoryStore(client: api.client, connectivity: StubConnectivity(), timeZone: .gmt)
        await store.refreshIfVisible(trackingRevision: nil)
        XCTAssertEqual(api.requestCount, 0)
        await store.loadIfNeeded(trackingRevision: 1)
        await store.refreshIfVisible(trackingRevision: nil)
        XCTAssertEqual(api.requestCount, 1)
        await store.loadIfNeeded(trackingRevision: 1)
        XCTAssertEqual(api.requestCount, 2)
        await store.refreshIfVisible(trackingRevision: 2)
        await store.loadIfNeeded(trackingRevision: 2)
        XCTAssertEqual(api.requestCount, 3)
        await store.refreshIfVisible(trackingRevision: nil)
        await store.loadIfNeeded(trackingRevision: 3, timeZone: TimeZone(identifier: "Asia/Tokyo"))
        XCTAssertEqual(api.requestCount, 4)
    }

    func testNegativeZero() {
        XCTAssertEqual(CompletionGradient.text(-0.001), CompletionGradient.text(0))
    }

    func testHistoryKeepsTheSelectedMonthWhenTheAccountZoneChanges() async throws {
        let oldZone = try XCTUnwrap(TimeZone(identifier: "Asia/Tokyo"))
        let newZone = try XCTUnwrap(TimeZone(identifier: "America/Chicago"))
        let now = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-07-15T12:00:00Z"))
        let api = StubbedAPI { _, _ in (.stub(status: 200), Fixtures.data("[]")) }
        defer { api.finish() }
        let store = HistoryStore(client: api.client, connectivity: StubConnectivity(), timeZone: oldZone, now: now)

        await store.updateTimeZone(newZone)

        XCTAssertEqual(store.dayBoundary.dayKey(for: store.month), "2026-07-01")
    }

    func testHistoryKeepsServerRecordPositionsAcrossASkippedCalendarDate() async throws {
        let zone = try XCTUnwrap(TimeZone(identifier: "Pacific/Apia"))
        let now = try XCTUnwrap(ISO8601DateFormatter().date(from: "2011-12-20T12:00:00Z"))
        // The route returns a position for every UTC date label, even December 30,
        // which had no local instants in Apia in 2011. The grid starts on November 27.
        let records = (0 ..< 42).map { offset in
            let percentage = offset == 33 ? "null" : String(offset)
            return #"{"totalPercentage":\#(percentage),"goalStatuses":[]}"#
        }
        let api = StubbedAPI { _, _ in (.stub(status: 200), Fixtures.data("[\(records.joined(separator: ","))]")) }
        defer { api.finish() }
        let store = HistoryStore(client: api.client, connectivity: StubConnectivity(), timeZone: zone, now: now)

        await store.load()

        XCTAssertEqual(store.records["2011-12-31"]?.totalPercentage, 34)
    }
}
