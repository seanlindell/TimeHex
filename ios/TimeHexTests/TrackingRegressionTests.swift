import Foundation
@testable import TimeHex
import XCTest

@MainActor
final class TrackingRegressionTests: XCTestCase {
    func testFutureStartAllowsNoSplit() {
        let now = Date()
        let start = now.addingTimeInterval(60)
        XCTAssertEqual(SplitFlowSheet.splitLimit(start: start, now: now), start)
    }

    func testAccountDayChangeDropsOldEntriesEvenOffline() async {
        let mode = ResponseMode()
        let harness = TrackingHarness { request, _ in
            if mode.isFailing {
                return (.stub(status: 500), Data())
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { harness.finish() }
        await harness.store.loadDay(startingAt: .distantPast)
        XCTAssertFalse(harness.store.entries.isEmpty)
        mode.startFailing()
        await harness.store.loadDay(startingAt: Date())
        XCTAssertTrue(harness.store.entries.isEmpty)
    }

    func testEarlierReadCannotCommitAfterNewerRead() async {
        let started = expectation(description: "First read suspended")
        let release = AsyncStream<Void>.makeStream()
        let mode = ResponseMode()
        let api = StubbedAPI(deviceToken: "fixture", onUnauthorized: { _ in
            started.fulfill()
            for await _ in release.stream {
                break
            }
        }, respond: { request, _ in
            if request.stubPath == "/api/flow/current", !mode.isFailing {
                return (.stub(status: 401), Data())
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
        })
        defer { api.finish() }
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = TrackingStore(client: api.client, connectivity: StubConnectivity(),
                                  recents: BucketRecents(defaults: defaults.suite),
                                  snapshotStore: TrackingSnapshotStore(defaults: defaults.suite))
        let old = Task { await store.load() }
        await fulfillment(of: [started], timeout: 5)
        mode.startFailing()
        await store.refresh()
        release.continuation.finish()
        await old.value
        XCTAssertTrue(store.flow.isRunning)
        XCTAssertNil(store.loadError)
    }

    func testDescriptionEditPreservesThePartOfAnEntryBeforeMidnight() async throws {
        let originalStart = 1_770_001_200
        let harness = TrackingHarness { request, _ in
            switch request.stubPath {
            case "/api/entry/today": (.stub(status: 200), Fixtures.data(Fixtures.splitDayEntries))
            default:
                TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
            }
        }
        defer { harness.finish() }

        await harness.store.load()
        let displayedEntry = try XCTUnwrap(harness.store.entries.first)
        var draft = EntryDraft(entry: displayedEntry)
        draft.description = "Corrected description"
        await harness.store.updateEntry(id: displayedEntry.id, to: draft)

        let request = try XCTUnwrap(harness.requests(to: "/api/entry/edit").first)
        let body = try XCTUnwrap(request.jsonBody)
        XCTAssertEqual(body["description"] as? String, "Corrected description")
        XCTAssertEqual(body["startTime"] as? Int, originalStart)
    }

    func testSnapshotPublishesAStoppedFlowWhenGoalProgressFails() async {
        let api = StubbedAPI { request, _ in
            switch request.stubPath {
            case "/api/flow/current": (.stub(status: 200), Fixtures.data(Fixtures.currentFlowIdle))
            case "/api/goal/progress": (.stub(status: 500), Data())
            case "/api/bucket/all": (.stub(status: 200), Fixtures.data(Fixtures.buckets))
            case "/api/composite/percentage": (.stub(status: 200), Fixtures.data(Fixtures.dayPercentage))
            default: (.stub(status: 404), Data())
            }
        }
        defer { api.finish() }
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let store = TrackingSnapshotStore(defaults: defaults.suite)
        var lastKnown = TrackingSnapshot.empty
        lastKnown.flow = TrackingSnapshot.preview.flow
        store.save(lastKnown)

        await TrackingSync.refresh(client: api.client, store: store)

        XCTAssertNotNil(store.load())
        XCTAssertNil(store.load()?.flow)
        XCTAssertEqual(api.requests.filter { $0.stubPath == "/api/flow/current" }.count, 1)
    }

    func testTrackingRefreshDoesNotRefetchCatalogWhenAccountHasNoTags() async {
        let harness = TrackingHarness { request, _ in
            switch request.stubPath {
            case "/api/tag/all": (.stub(status: 200), Data("[]".utf8))
            default: TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
            }
        }
        defer { harness.finish() }

        await harness.store.load()
        XCTAssertEqual(harness.requests(to: "/api/bucket/all").count, 1)
        XCTAssertEqual(harness.requests(to: "/api/tag/all").count, 1)

        await harness.store.refresh()

        XCTAssertEqual(harness.requests(to: "/api/bucket/all").count, 1, "Refresh must not re-fetch buckets when account has 0 tags")
        XCTAssertEqual(harness.requests(to: "/api/tag/all").count, 1, "Refresh must not re-fetch tags when account has 0 tags")
    }

    func testMultiTagSaveIsOneGuardedWrite() async {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(tagIds: [3]))
        defer { harness.finish() }
        await harness.store.load()
        await harness.store.setFlowTags([3, 4, 5])
        let writes = harness.requests(to: "/api/flow/replace")
        XCTAssertEqual(writes.count, 1)
        XCTAssertEqual(writes.first?.jsonBody?["expectedFlowId"] as? Int, 12)
        XCTAssertEqual(writes.first?.jsonBody?["newTags"] as? [Int], [3, 4, 5])
        XCTAssertTrue(harness.requests(to: "/api/flow/add-tag").isEmpty)
    }
}
