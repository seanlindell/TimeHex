import ActivityKit
import Foundation
@testable import TimeHex
import XCTest

@MainActor
final class SurfaceRegressionTests: XCTestCase {
    func testEndedActivitiesDoNotArmRefresh() {
        XCTAssertFalse(FlowRefreshTask.shouldPoll([.ended, .dismissed]))
        XCTAssertTrue(FlowRefreshTask.shouldPoll([.ended, .stale]))
    }

    func testTrackLink() throws {
        XCTAssertTrue(try AppShell.opensTrack(XCTUnwrap(URL(string: "timehex://track"))))
        XCTAssertFalse(try AppShell.opensTrack(XCTUnwrap(URL(string: "https://track"))))
    }

    func testCachedGoalsAndMaxOnlyCompletion() throws {
        var empty = TrackingSnapshot.empty
        empty.overallPercentage = 0
        XCTAssertNil(empty.displayPercentage)
        XCTAssertNil(TrackingSnapshot.empty.cacheDate(for: .goals))
        var goal = try XCTUnwrap(TrackingSnapshot.preview.goals.first)
        goal.status = .complete
        goal.fractionOfMinimum = nil
        XCTAssertEqual(goal.barFraction, 1)
    }
}
