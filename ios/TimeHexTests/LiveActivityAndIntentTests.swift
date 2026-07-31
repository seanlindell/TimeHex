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

    /// A stale reading is the documented compromise for having no push channel;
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
