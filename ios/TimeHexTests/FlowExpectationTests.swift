//
//  FlowExpectationTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Split, Adjust and the tag picker act on the timer the user was looking at,
/// not on whatever happens to be running when the request lands (IOS-2,
/// IOS-10): what they send was chosen for that timer. Start, Switch and Stop
/// act on whatever is running, as a deliberate choice: ending a timer that
/// changed on another device is what the user asked for, whichever it is.
///
/// The server checks `expectedStartTime` on `flow/split` and `expectedFlowId`
/// on `flow/replace`; these pin that the app sends them where it should and
/// not where it shouldn't, and that a refusal reaches the user rather than
/// reading as success.
@MainActor
@Suite("Flow expectations")
struct FlowExpectationTests {
    /// Another timer than the fixtures' running one (`Id` 12, started at
    /// 1770010000): what the server has after a switch on another device.
    private nonisolated static let otherFlow = TrackingStub.runningFlow(bucketId: 2)
        .replacingOccurrences(of: "\"Id\": 12", with: "\"Id\": 13")
        .replacingOccurrences(of: "1770010000", with: "1770019000")

    @Test("Stop sends no expectation: it stops whatever is running")
    func stopSendsNoExpectation() async throws {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.stopFlow()

        let request = try #require(harness.requests(to: "/api/flow/stop").first)
        #expect(request.jsonBody?["expectedStartTime"] == nil)
    }

    @Test("a refused stop is reported and the timer re-read")
    func refusedStopRereads() async {
        let mode = ResponseMode()
        let harness = TrackingHarness { request, _ in
            if request.stubPath == "/api/flow/stop" {
                return TrackingStub.rejection("No flows found")
            }
            return TrackingStub.read(request, flowJSON: mode.isFailing ? Self.otherFlow : Fixtures.currentFlowRunning)
        }
        defer { harness.finish() }

        await harness.store.load()
        mode.startFailing()
        await harness.store.stopFlow()

        #expect(harness.store.actionError == "No flows found")
        // The screen now shows the timer that is really running.
        #expect(harness.store.flow.id == 13)
    }

    @Test("IOS-2: split sends the start of the flow the sheet opened on")
    func splitSendsObservedStart() async throws {
        let harness = TrackingHarness(flowJSON: Self.otherFlow)
        defer { harness.finish() }

        // The store has refreshed to another timer since the sheet opened.
        await harness.store.load()
        let opened = try JSONDecoder().decode(CurrentFlow.self, from: Fixtures.data(Fixtures.currentFlowRunning))
        await harness.store.splitFlow(at: Date(timeIntervalSince1970: 1_770_012_000), bucketId: 2, observed: opened)

        let body = try #require(harness.requests(to: "/api/flow/split").first?.jsonBody)
        #expect(body["expectedStartTime"] as? Int == 1_770_010_000)
    }

    @Test("IOS-2: split without a sheet's flow guards on the flow shown")
    func splitSendsShownStart() async throws {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.splitFlow(at: Date(timeIntervalSince1970: 1_770_012_000), bucketId: 2)

        let body = try #require(harness.requests(to: "/api/flow/split").first?.jsonBody)
        #expect(body["expectedStartTime"] as? Int == 1_770_010_000)
    }

    @Test("IOS-10: adjust sends the id of the flow the sheet opened on")
    func adjustSendsObservedId() async throws {
        let harness = TrackingHarness(flowJSON: Self.otherFlow)
        defer { harness.finish() }

        await harness.store.load()
        let opened = try JSONDecoder().decode(CurrentFlow.self, from: Fixtures.data(Fixtures.currentFlowRunning))
        await harness.store.adjustFlow(bucketId: 1, description: "Fixed", tagIds: [], observed: opened)

        let body = try #require(harness.requests(to: "/api/flow/replace").first?.jsonBody)
        #expect(body["expectedFlowId"] as? Int == 12)
    }

    @Test("IOS-10: an adjustment the server refuses is reported, not counted as done")
    func refusedAdjustIsReported() async {
        let mode = ResponseMode()
        let harness = TrackingHarness { request, _ in
            if request.stubPath == "/api/flow/replace" {
                return TrackingStub.rejection("Could not update flow")
            }
            return TrackingStub.read(request, flowJSON: mode.isFailing ? Fixtures.currentFlowIdle : Fixtures.currentFlowRunning)
        }
        defer { harness.finish() }

        await harness.store.load()
        let recentsBefore = BucketRecents(defaults: harness.defaults).ids
        // Stopped on the web while the sheet was open.
        mode.startFailing()
        await harness.store.adjustFlow(bucketId: 2, description: "Fixed", tagIds: [])

        #expect(harness.store.actionError == "Could not update flow")
        #expect(!harness.store.flow.isRunning)
        #expect(BucketRecents(defaults: harness.defaults).ids == recentsBefore)
    }

    @Test("a tag change made through flow/replace is guarded by the flow's id")
    func tagReplaceSendsId() async throws {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(bucketId: 2, tagIds: [3, 4]))
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.setFlowTags([3])

        let body = try #require(harness.requests(to: "/api/flow/replace").first?.jsonBody)
        #expect(body["expectedFlowId"] as? Int == 12)
    }

    @Test("flow/stop sends a body only when it has an expectation")
    func stopBody() async throws {
        let api = StubbedAPI { _, _ in (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull)) }
        defer { api.finish() }

        _ = try await api.client.stopFlow(expectedStartTime: 1_770_010_000)
        _ = try await api.client.replaceFlow(bucketId: 1, description: nil, tagIds: [])

        #expect(api.requests.first?.jsonBody?["expectedStartTime"] as? Int == 1_770_010_000)
        // Omitted, not null: the server treats a missing id as a legacy client.
        #expect(api.requests.last?.jsonBody?.keys.contains("expectedFlowId") == false)
    }

    @Test("review 1: a tag selection made for another segment is refused, not applied")
    func tagsForAnotherSegmentAreRefused() async throws {
        let harness = TrackingHarness(flowJSON: Self.otherFlow)
        defer { harness.finish() }

        await harness.store.load()
        let opened = try JSONDecoder().decode(CurrentFlow.self, from: Fixtures.data(Fixtures.currentFlowRunning))
        await harness.store.setFlowTags([3], observed: opened)

        #expect(harness.store.actionError != nil)
        #expect(!harness.requestPaths.contains { $0.hasPrefix("/api/flow/") && $0 != "/api/flow/current" })
    }

    @Test("review 3: a tag selection for a timer stopped elsewhere is refused, not dropped silently")
    func tagsForAStoppedTimerAreRefused() async throws {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.load()
        let opened = try JSONDecoder().decode(CurrentFlow.self, from: Fixtures.data(Fixtures.currentFlowRunning))
        await harness.store.setFlowTags([3], observed: opened)

        #expect(harness.store.actionError != nil)
    }

    @Test("Start and Switch send no expectation: whatever is running is banked")
    func startAndSwitchSendNoExpectation() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.startFlow(bucketId: 2)

        let bodies = harness.requests(to: "/api/flow/new").compactMap(\.jsonBody)
        #expect(bodies.count == 1)
        #expect(bodies.first?.keys.contains("expectedStartTime") == false)
    }

    @Test("the Stop intent stops whatever is running, and names it")
    func stopIntentStopsWhatIsRunning() async throws {
        // A widget may still draw the fixtures' timer; the server has since
        // switched to another one, which is the one stopped.
        let api = StubbedAPI { request, _ in TrackingStub.read(request, flowJSON: Self.otherFlow) }
        defer { api.finish() }
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }

        let dialog = try await StopFlowIntent.stop(
            client: api.client,
            snapshots: TrackingSnapshotStore(defaults: defaults.suite)
        )

        // Guarded only on the timer the intent has just read, so its dialog
        // names the one that was stopped.
        let stop = try #require(api.requests.first { $0.stubPath == "/api/flow/stop" })
        #expect(stop.jsonBody?["expectedStartTime"] as? Int == 1_770_019_000)
        #expect(dialog.hasPrefix("Stopped"))
    }
}
