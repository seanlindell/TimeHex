//
//  LiveActivityAndIntentTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// The Live Activity's content is the one thing here a user stares at for
/// hours, so what goes into it is pinned down even though the ActivityKit calls
/// themselves can't run under test (the framework reports activities as
/// disabled in a test host).
@Suite("Live activity content")
struct FlowActivityContentTests {
    private let flow = TrackingSnapshot.Flow(
        bucketId: 1,
        bucketName: "Deep Work",
        colorHex: "#22c55e",
        description: "Chapter 3",
        startedAt: Date(timeIntervalSince1970: 1_770_010_000)
    )

    @Test("Content carries what the island draws")
    func mapsFromSnapshotFlow() {
        let state = FlowActivityAttributes.ContentState(flow)

        #expect(state.bucketName == "Deep Work")
        #expect(state.bucketColorHex == "#22c55e")
        #expect(state.flowDescription == "Chapter 3")
        #expect(state.startedAt == flow.startedAt)
    }

    /// The timer counts from `startedAt` with no further updates, so an
    /// adjusted or split flow is only correct if the new start time reaches the
    /// activity — which means the content has to actually differ.
    @Test("A moved start time is a different content state")
    func startTimeChangeIsVisible() {
        var moved = flow
        moved.startedAt = flow.startedAt.addingTimeInterval(600)

        #expect(FlowActivityAttributes.ContentState(flow) != FlowActivityAttributes.ContentState(moved))
    }

    /// ActivityKit round-trips the state through `Codable`; a shape it can't
    /// decode would fail silently at runtime rather than at build time.
    @Test("Content survives ActivityKit's encoding")
    func contentRoundTrips() throws {
        let state = FlowActivityAttributes.ContentState(flow)
        let decoded = try JSONDecoder().decode(
            FlowActivityAttributes.ContentState.self,
            from: JSONEncoder().encode(state)
        )

        #expect(decoded == state)
    }

    /// A stale reading is the documented compromise where no push arrives;
    /// the tolerance is what decides when the island admits it.
    @Test("The stale tolerance leaves room for an ordinary long flow")
    func staleToleranceIsNotTooTight() {
        #expect(FlowActivityController.staleTolerance >= 30 * 60)
    }
}

/// Intents run in a process with no UI, so the only thing they can do with a
/// failure is say it out loud.
@Suite("Flow intents")
struct FlowIntentTests {
    private func actionResult(success: Bool, message: String) throws -> ActionResult<NoResponseObject> {
        let json = #"{"Success":\#(success),"Message":"\#(message)","ResponseObject":null}"#
        return try JSONDecoder().decode(ActionResult<NoResponseObject>.self, from: Data(json.utf8))
    }

    @Test("A rejected action surfaces the server's reason")
    func rejectionCarriesMessage() throws {
        let result = try actionResult(success: false, message: "Bucket not found")

        #expect(throws: IntentFailure.self) {
            try FlowIntentSupport.check(result)
        }
    }

    @Test("A successful action throws nothing")
    func successPassesThrough() throws {
        let result = try actionResult(success: true, message: "")
        try FlowIntentSupport.check(result)
    }

    /// The API sends an empty `Message` on some failures; Siri saying nothing
    /// at all reads as the action having worked.
    @Test("A silent rejection still gets a spoken reason")
    func emptyMessageGetsFallback() throws {
        let result = try actionResult(success: false, message: "")

        do {
            try FlowIntentSupport.check(result)
            Issue.record("Expected a failure")
        } catch let failure as IntentFailure {
            #expect(!failure.message.isEmpty)
        } catch {
            Issue.record("Unexpected error: \(error)")
        }
    }

    @Test("A bucket entity keeps the id the API needs")
    func bucketEntityMapsFromBucket() {
        let bucket = Bucket(id: 7, name: "Reading", code: "RD", color: "#3b82f6", userId: 1, deleted: false)
        let entity = BucketEntity(bucket)

        #expect(entity.id == 7)
        #expect(entity.name == "Reading")
        #expect(entity.code == "RD")
    }

    /// The quick-start buttons build their intent from the cached snapshot, so
    /// that path has to produce the same entity as the live one.
    @Test("A cached bucket makes the same entity as a fetched one")
    func bucketEntityMapsFromSnapshot() {
        let bucket = Bucket(id: 7, name: "Reading", code: "RD", color: "#3b82f6", userId: 1, deleted: false)
        let cached = TrackingSnapshot.QuickStartBucket(bucket)

        #expect(BucketEntity(cached) == BucketEntity(bucket))
    }
}

/// The background poll only exists if the app's Info.plist lets the system
/// launch the app for it, so the two halves are pinned to each other here.
@Suite("Background refresh configuration")
struct FlowRefreshConfigurationTests {
    @Test("The plist permits the identifier the app registers, under its own bundle ID")
    func identifierIsPermittedAndDerived() throws {
        let identifier = try #require(FlowRefreshTask.identifier)
        let bundleId = try #require(Bundle.main.bundleIdentifier)
        let permitted = Bundle.main.object(forInfoDictionaryKey: "BGTaskSchedulerPermittedIdentifiers") as? [String]

        #expect(permitted == [identifier])
        #expect(identifier == "\(bundleId).flow-refresh")
    }

    @Test("The app may be launched in the background for it")
    func fetchBackgroundModeIsDeclared() {
        let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String]

        #expect(modes?.contains("fetch") == true)
    }

    /// The stale notice is the fallback for a poll iOS didn't run; a poll asked
    /// for less often than the notice appears would make the notice the rule.
    @Test("The poll asks for a run well inside the stale window")
    func intervalFitsInsideStaleTolerance() {
        #expect(FlowRefreshTask.interval >= 60)
        #expect(FlowRefreshTask.interval * 2 <= FlowActivityController.staleTolerance)
        #expect(FlowRefreshTask.pushedInterval * 2 <= FlowActivityController.pushedStaleTolerance)
    }
}

/// The background poll and the read intents publish a flow on its own, so the
/// cache and the widget reloads have to behave without the rest of a snapshot.
@MainActor
@Suite("Publishing a flow on its own")
struct FlowPublishTests {
    /// A throwaway suite, since these run in parallel and the real snapshot
    /// lives in the App Group, which a test must not scribble on.
    private let store: TrackingSnapshotStore

    private let flow = TrackingSnapshot.Flow(
        bucketId: 1,
        bucketName: "Deep Work",
        colorHex: "#22c55e",
        description: nil,
        startedAt: Date(timeIntervalSince1970: 1_770_010_000)
    )

    init() {
        let name = "timehex.tests.\(UUID().uuidString)"
        UserDefaults().removePersistentDomain(forName: name)
        store = TrackingSnapshotStore(defaults: UserDefaults(suiteName: name)!)
    }

    @Test("A new flow is cached and counts as a change")
    func newFlowIsAChange() async {
        let changed = await TrackingSync.publish(flow: flow, store: store)

        #expect(changed)
        #expect(store.load()?.flow == flow)
    }

    @Test("The same flow again is not a change, so the widgets aren't reloaded for it")
    func sameFlowIsNotAChange() async {
        await TrackingSync.publish(flow: flow, store: store)

        let changed = await TrackingSync.publish(flow: flow, store: store)

        #expect(!changed)
    }

    @Test("A stopped flow clears the cached one and keeps the rest of the snapshot")
    func stoppedFlowKeepsTheRest() async {
        store.save(.preview)

        let changed = await TrackingSync.publish(flow: nil, store: store)

        #expect(changed)
        #expect(store.load()?.flow == nil)
        #expect(store.load()?.goals.isEmpty == false)
    }

    @Test("A flow read on its own does not make the cached goals look newer")
    func flowReadLeavesTheGoalsTimestampAlone() async throws {
        let goalsRead = Date(timeIntervalSince1970: 1_770_100_000)
        store.merge(.goals, now: goalsRead) { $0.overallPercentage = 10 }

        await TrackingSync.publish(flow: flow, store: store)

        let loaded = try #require(store.load())
        #expect(loaded.capturedAt(of: .goals) == goalsRead)
        #expect(loaded.capturedAt(of: .flow) > goalsRead)
    }

    @Test("The background read asks for the flow alone and caches it")
    func refreshFlowCachesTheRead() async {
        let api = StubbedAPI { request, _ in
            TrackingStub.read(request, flowJSON: TrackingStub.runningFlow(bucketId: 3))
        }
        defer { api.finish() }

        await TrackingSync.refreshFlow(client: api.client, store: store)

        #expect(api.requests.map(\.stubPath) == ["/api/flow/current"])
        #expect(store.load()?.flow?.bucketId == 3)
    }

    @Test("A failed background read leaves the cache alone")
    func failedRefreshKeepsTheCache() async {
        await TrackingSync.publish(flow: flow, store: store)
        let api = StubbedAPI { _, _ in (.stub(status: 500), Data()) }
        defer { api.finish() }

        await TrackingSync.refreshFlow(client: api.client, store: store)

        #expect(store.load()?.flow == flow)
    }

    /// The Refresh button is about the island; a request that only the widgets
    /// need must not stand between the tap and a corrected flow.
    @Test("The refresh action publishes the flow even when the goals request fails")
    func refreshSurvivesAGoalsFailure() async throws {
        await TrackingSync.publish(flow: flow, store: store)
        let api = StubbedAPI { request, _ in
            switch request.stubPath {
            case "/api/goal/progress": (.stub(status: 500), Data())
            default: TrackingStub.read(request, flowJSON: TrackingStub.runningFlow(bucketId: 5))
            }
        }
        defer { api.finish() }

        let dialog = try await FlowIntentSupport.refresh(client: api.client, store: store)

        #expect(store.load()?.flow?.bucketId == 5)
        #expect(String(localized: dialog).hasPrefix("You've been tracking Deep Work"))
    }

    @Test("A failed flow read is reported to the person who asked, not swallowed")
    func refreshReportsAFlowFailure() async {
        let api = StubbedAPI { _, _ in (.stub(status: 500), Data()) }
        defer { api.finish() }

        await #expect(throws: IntentFailure.self) {
            try await FlowIntentSupport.refresh(client: api.client, store: store)
        }
    }
}

/// Every intent that reports the flow says it the same way.
@Suite("Flow dialog")
struct FlowDialogTests {
    private func text(bucket: String?, elapsed: TimeInterval?) -> String {
        String(localized: FlowIntentSupport.dialog(bucket: bucket, elapsed: elapsed))
    }

    @Test("Nothing running is said plainly")
    func idle() {
        #expect(text(bucket: nil, elapsed: nil) == "Nothing is running.")
    }

    @Test("A running flow names the bucket and the elapsed time")
    func running() {
        #expect(text(bucket: "Deep Work", elapsed: 3725) == "You've been tracking Deep Work for 1h 2m.")
    }

    @Test("A flow with no start time still names the bucket")
    func runningWithoutStart() {
        #expect(text(bucket: "Deep Work", elapsed: nil) == "You're tracking Deep Work.")
    }
}
