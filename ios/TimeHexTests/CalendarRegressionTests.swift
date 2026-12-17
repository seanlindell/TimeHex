import Foundation
@testable import TimeHex
import XCTest

@MainActor
final class CalendarRegressionTests: XCTestCase {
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

    func testHeatmapFailureAllowsRetry() async {
        let api = StubbedAPI { _, _ in (.stub(status: 500), Data()) }
        defer { api.finish() }
        let store = HistoryStore(client: api.client, connectivity: StubConnectivity(), timeZone: .gmt)
        await store.loadHeatmap()
        XCTAssertTrue(store.heatmapFailed)
        XCTAssertFalse(store.isLoadingHeatmap)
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
