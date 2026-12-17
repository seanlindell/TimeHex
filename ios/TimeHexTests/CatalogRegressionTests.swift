import SwiftUI
@testable import TimeHex
import XCTest

@MainActor
final class CatalogRegressionTests: XCTestCase {
    func testLongDurationSurvivesMinuteEdit() {
        var seconds = 25 * 3600
        let wheel = DurationWheel(seconds: Binding(get: { seconds }, set: { seconds = $0 }))
        wheel.minuteBinding.wrappedValue = 2
        XCTAssertEqual(seconds, 25 * 3600 + 120)
    }

    func testLegacyCodeCanStayUnchanged() {
        XCTAssertTrue(CodeRules.isValid("AB", original: "AB"))
        XCTAssertFalse(CodeRules.isValid("AB", original: "CD"))
    }

    func testBucketManagementLoadDoesNotFanOutDeleteImpactForEveryDeletedBucket() async {
        let deletedJSON = "[" + (1 ... 25).map { id in
            """
            {"Id":\(id),"Name":"Archived \(id)","Code":"B\(String(format: "%02d", id))","Color":"#22c55e","UserId":7,"Deleted":true}
            """
        }.joined(separator: ",") + "]"

        let api = StubbedAPI { request, _ in
            switch request.stubPath {
            case "/api/bucket/all": (.stub(status: 200), Data("[]".utf8))
            case "/api/bucket/alldeleted": (.stub(status: 200), Data(deletedJSON.utf8))
            case let path where path.hasPrefix("/api/bucket/deleteimpact/"): (.stub(status: 200), Data(#"{"EntryCount":3}"#.utf8))
            default: (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
            }
        }
        defer { api.finish() }

        let store = BucketManagementStore(
            client: api.client,
            connectivity: StubConnectivity(isOnline: true),
            catalog: CatalogRevision()
        )
        await store.load()

        let impactCalls = api.requests.filter { $0.stubPath.hasPrefix("/api/bucket/deleteimpact/") }
        XCTAssertEqual(impactCalls.count, 0, "Opening Buckets should not fire an N+1 burst of deleteimpact calls")
    }

    func testGoalDraftRejectsNameExceedingServerMaxLength() {
        let draft = GoalDraft(name: String(repeating: "a", count: 256), code: "WORK", colorHex: "#22c55e", buckets: [1])
        XCTAssertFalse(draft.isValid, "GoalDraft must reject names longer than the server's 255-character CATALOG_NAME_MAX_LENGTH")
    }
}
