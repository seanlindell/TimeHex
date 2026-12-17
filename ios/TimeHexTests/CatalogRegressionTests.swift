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

    func testOnlyTheActivePresenterShowsASaveFailure() async {
        let api = StubbedAPI { _, _ in TrackingStub.rejection("Code already used") }
        defer { api.finish() }
        let store = TagManagementStore(client: api.client, connectivity: StubConnectivity(), catalog: CatalogRevision())
        await store.create(name: "Work", code: "WRK", colorHex: "#22c55e")
        let list = store.actionErrorBinding(when: false)
        let sheet = store.actionErrorBinding(when: true)
        XCTAssertTrue(sheet.wrappedValue)
        XCTAssertFalse(list.wrappedValue)
        list.wrappedValue = false
        XCTAssertEqual(store.actionError, "Code already used")
        sheet.wrappedValue = false
        XCTAssertNil(store.actionError)
    }

    func testDurationLimitOnlyOffersWholeHoursAtSevenDays() {
        var seconds = 604_799
        let wheel = DurationWheel(seconds: Binding(get: { seconds }, set: { seconds = $0 }))
        XCTAssertEqual(wheel.subhourOptionCount, 60)
        seconds += 1
        XCTAssertEqual(wheel.subhourOptionCount, 1)
        seconds -= 3600
        XCTAssertEqual(wheel.subhourOptionCount, 60)
    }

    func testOversizedLegacyDurationHasValidSelectionsAndCanBeCorrected() {
        var seconds = 170 * 3600 + 123
        let wheel = DurationWheel(seconds: Binding(get: { seconds }, set: { seconds = $0 }))
        XCTAssertEqual(wheel.hourBinding.wrappedValue, 168)
        XCTAssertEqual(wheel.minuteBinding.wrappedValue, 0)
        XCTAssertEqual(wheel.secondBinding.wrappedValue, 0)
        XCTAssertEqual(seconds, 170 * 3600 + 123)
        wheel.hourBinding.wrappedValue = 24
        XCTAssertEqual(seconds, 24 * 3600)
    }

    func testNameWarningUsesTheSameTrimmedLimitAsSave() {
        let name = String(repeating: "a", count: 255) + " "
        let draft = GoalDraft(name: name, code: "WORK", colorHex: "#22c55e", buckets: [1])
        XCTAssertTrue(draft.isValid)
        XCTAssertFalse(IdentityFields.nameTooLong(name))
        XCTAssertTrue(IdentityFields.nameTooLong(name + "b"))
    }

    func testGoalOverrideFailureReachesTheSharedAlertUntilDismissed() async {
        let api = StubbedAPI { _, _ in
            (.stub(status: 200), Data(#"{"Success":false,"Message":"Rejected","ResponseObject":"Override changed."}"#.utf8))
        }
        defer { api.finish() }
        let store = GoalManagementStore(client: api.client, connectivity: StubConnectivity(), catalog: CatalogRevision())
        await store.deleteOverride(id: 1)
        XCTAssertTrue(store.actionErrorBinding.wrappedValue)
        XCTAssertEqual(store.actionError, "Override changed.")
        store.actionErrorBinding.wrappedValue = false
        XCTAssertNil(store.actionError)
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
