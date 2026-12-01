//
//  FlowExpectationTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Stop, Split and Adjust act on the timer the user was looking at, not on
/// whatever happens to be running when the request lands (IOS-2, IOS-10).
///
/// The server checks `expectedStartTime` on `flow/stop` and `flow/split`, and
/// `expectedFlowId` on `flow/replace`; these pin that the app sends them, and
/// that a refusal reaches the user rather than reading as success.
@MainActor
@Suite("Flow expectations")
struct FlowExpectationTests {
    /// Another timer than the fixtures' running one (`Id` 12, started at
    /// 1770010000): what the server has after a switch on another device.
    private nonisolated static let otherFlow = TrackingStub.runningFlow(bucketId: 2)
        .replacingOccurrences(of: "\"Id\": 12", with: "\"Id\": 13")
        .replacingOccurrences(of: "1770010000", with: "1770019000")

    @Test("IOS-2: stop sends the start of the flow shown to the user")
    func stopSendsShownStart() async throws {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.load()
        let displayedStart = try #require(harness.store.flow.startTime)
        await harness.store.stopFlow()

        let request = try #require(harness.requests(to: "/api/flow/stop").first)
        #expect(request.jsonBody?["expectedStartTime"] as? Int == Int(displayedStart))
    }

    @Test("IOS-2: a stop refused for a timer changed elsewhere is reported and re-read")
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

    @Test("review 1: stop sends the flow tapped, even after a refresh brought in another")
    func stopSendsTappedFlow() async throws {
        let harness = TrackingHarness(flowJSON: Self.otherFlow)
        defer { harness.finish() }

        await harness.store.load()
        let tapped = try JSONDecoder().decode(CurrentFlow.self, from: Fixtures.data(Fixtures.currentFlowRunning))
        await harness.store.stopFlow(observed: tapped)

        let body = try #require(harness.requests(to: "/api/flow/stop").first?.jsonBody)
        #expect(body["expectedStartTime"] as? Int == 1_770_010_000)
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

    @Test("review 2: Switch sends the shown start, and Start sends null")
    func switchAndStartSendExpectation() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.startFlow(bucketId: 2, expecting: .startedAt(1_770_010_000))
        await harness.store.startFlow(bucketId: 2, expecting: .nothingRunning)
        await harness.store.startFlow(bucketId: 2)

        let bodies = harness.requests(to: "/api/flow/new").compactMap(\.jsonBody)
        #expect(bodies.count == 3)
        #expect(bodies[0]["expectedStartTime"] as? Int == 1_770_010_000)
        #expect(bodies[1]["expectedStartTime"] is NSNull)
        // No expectation: the key is left out, which the server reads as "whatever is running".
        #expect(bodies[2].keys.contains("expectedStartTime") == false)
    }

    @Test("review 4: a widget or Live Activity Stop for a replaced timer sends no stop")
    func staleDisplayedStopSendsNothing() async throws {
        // The control still draws the fixtures' timer (start 1770010000); the
        // server has since switched to another one.
        let shown = try JSONDecoder().decode(CurrentFlow.self, from: Fixtures.data(Fixtures.currentFlowRunning))
        let shownStart = try #require(shown.startDate)
        let intent = StopFlowIntent(displaying: shownStart)
        #expect(intent.expectedStartTime == 1_770_010_000)

        let api = StubbedAPI { request, _ in TrackingStub.read(request, flowJSON: Self.otherFlow) }
        defer { api.finish() }
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }

        let dialog = try await StopFlowIntent.stop(
            client: api.client,
            expectedStartTime: intent.expectedStartTime,
            snapshots: TrackingSnapshotStore(defaults: defaults.suite)
        )

        #expect(!api.requests.contains { $0.stubPath == "/api/flow/stop" })
        #expect(dialog.contains("nothing was stopped"))
    }

    @Test("review 5: the Stop for a displayed timer guards on that timer's start")
    func displayedStopGuardsOnTheTimersStart() throws {
        let flow = try #require(TrackingSnapshot.preview.flow)
        #expect(StopFlowIntent(displaying: flow).expectedStartTime == Epoch.seconds(from: flow.startedAt))

        // A Live Activity outlives the timers it shows, so its request date
        // is never the start to guard on.
        let state = FlowActivityAttributes.ContentState(flow)
        #expect(StopFlowIntent(displaying: state).expectedStartTime == Epoch.seconds(from: flow.startedAt))
    }

    /// The widget sources, when this run can see them (a simulator on the
    /// build machine); a device or another machine skips the check below.
    private nonisolated static let widgetSources = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("TimeHexWidgets")

    @Test(
        "review 5: every displayed Stop control is built from what it draws",
        .enabled(if: FileManager.default.fileExists(atPath: widgetSources.path))
    )
    func displayedStopControlsUseTheGuard() throws {
        // A source check: SwiftUI can't show which intent a button holds, and
        // the widget extension isn't importable here. Every Stop in a widget
        // must be built from the value it draws, through the initializers
        // tested above; any other form (the parameterless intent, or a date
        // picked by hand) fails.
        let allowed = [
            "CurrentFlowWidget.swift": "StopFlowIntent(displaying: flow)",
            "FlowLiveActivity.swift": "StopFlowIntent(displaying: state)",
        ]
        for (file, form) in allowed {
            let source = try String(contentsOf: Self.widgetSources.appendingPathComponent(file), encoding: .utf8)
            let all = source.components(separatedBy: "StopFlowIntent(").count - 1
            let guarded = source.components(separatedBy: form).count - 1
            #expect(guarded >= 1, "\(file) has a Stop built from what it draws")
            #expect(all == guarded, "\(file) builds a Stop some other way")
        }
    }
}
