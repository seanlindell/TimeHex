//
//  TrackingStoreTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Loading, connectivity, and the running flow — #75 and #80.
@MainActor
@Suite("Tracking store")
struct TrackingStoreTests {
    // MARK: - Loading

    @Test("a load fills the flow, today's entries, buckets, and tags")
    func loadsEverything() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.load()

        #expect(harness.store.flow.isRunning)
        #expect(harness.store.entries.count == 2)
        #expect(harness.store.buckets.count == 2)
        #expect(harness.store.tags.count == 1)
        #expect(harness.store.hasLoaded)
        #expect(harness.store.loadError == nil)
    }

    /// The widgets and the Live Activity only ever see what a load publishes,
    /// so a load that fills the screen but not the snapshot would leave the
    /// Home Screen quietly wrong.
    @Test("#84/#85: a load publishes the flow and buckets to the shared snapshot")
    func loadPublishesSnapshot() async throws {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.load()

        let snapshot = try #require(harness.snapshots.load())
        #expect(snapshot.flow?.bucketName == "Deep Work")
        #expect(snapshot.quickStartBuckets.map(\.id) == harness.store.orderedBuckets.map(\.id))
    }

    @Test("#84: stopping the flow clears it from the shared snapshot")
    func stopClearsPublishedFlow() async throws {
        let mode = ResponseMode()
        let harness = TrackingHarness { request, _ in
            let flow = mode.isFailing ? Fixtures.currentFlowIdle : Fixtures.currentFlowRunning
            return TrackingStub.read(request, flowJSON: flow)
        }
        defer { harness.finish() }

        await harness.store.load()
        #expect(harness.snapshots.load()?.flow != nil)

        // The stop succeeds and the re-read that follows it finds nothing
        // running — the same sequence a stop on the web produces.
        mode.startFailing()
        await harness.store.stopFlow()

        #expect(try #require(harness.snapshots.load()).flow == nil)
    }

    @Test("#80: a failed refresh keeps the last good data on screen")
    func failedRefreshKeepsData() async {
        let mode = ResponseMode()
        let harness = TrackingHarness { request, _ in
            if mode.isFailing {
                throw URLError(.notConnectedToInternet)
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
        }
        defer { harness.finish() }

        await harness.store.load()
        mode.startFailing()
        await harness.store.refresh()

        // The whole point of the offline state: read-only, not empty.
        #expect(harness.store.entries.count == 2)
        #expect(harness.store.buckets.count == 2)
        #expect(harness.store.flow.isRunning)
        #expect(harness.store.loadError == .transport(code: .notConnectedToInternet))
        #expect(harness.store.isOffline)
    }

    @Test("#80: a server error is reported as one, not as being offline")
    func serverErrorIsNotOffline() async {
        let harness = TrackingHarness { _, _ in (.stub(status: 500), Data()) }
        defer { harness.finish() }

        await harness.store.load()

        #expect(harness.store.hasLoaded == false)
        #expect(harness.store.isOffline == false)
        #expect(harness.store.loadError == .http(status: 500, body: ""))
    }

    @Test("#80: no route means no write is attempted")
    func refusesWritesWhileOffline() async {
        let harness = TrackingHarness(online: false, flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.startFlow(bucketId: 1)

        // Nothing is queued until Phase 8, so the honest answer is to refuse
        // rather than to fail silently or to spin.
        #expect(harness.api.requestCount == 0)
        #expect(harness.store.actionError != nil)
    }

    @Test("today's total includes the running flow")
    func trackedTodayIncludesTheFlow() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.load()

        // The fixture's flow starts at 1770010000.
        let now = Date(timeIntervalSince1970: 1_770_010_600)
        let entriesTotal = harness.store.entries.reduce(0) { $0 + $1.duration }
        for fillType in UserSettings.EntryFillType.allCases {
            #expect(harness.store.trackedToday(asOf: now, boundary: Self.utc, fillType: fillType) == entriesTotal + 600)
        }
    }

    private static let utc = DayBoundary(timeZone: .gmt)

    @Test("#369: a flow that crossed midnight counts what today owns of it", arguments: [
        (UserSettings.EntryFillType.endTime, 7200.0),
        (.splitTime, 5400.0),
        (.startTime, 0.0),
    ])
    func trackedTodayFollowsDayOwnership(fillType: UserSettings.EntryFillType, owned: Double) async throws {
        // The fixture's flow starts at 1770010000, 05:26:40 UTC. In this zone
        // midnight falls half an hour later.
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }
        let midnight = Date(timeIntervalSince1970: 1_770_011_800)
        let boundary = try DayBoundary(timeZone: #require(TimeZone(secondsFromGMT: -21400)))
        #expect(boundary.startOfDay(for: midnight) == midnight)

        await harness.store.loadDay(startingAt: midnight)

        let entries = harness.store.entries.reduce(0) { $0 + $1.ownedDuration }
        func flowPart(at now: Date) -> TimeInterval {
            harness.store.trackedToday(asOf: now, boundary: boundary, fillType: fillType) - entries
        }
        #expect(flowPart(at: midnight.addingTimeInterval(5400)) == owned)
        // The view's minute tick can still be before midnight when today's entries land.
        #expect(flowPart(at: midnight.addingTimeInterval(-20)) == (fillType == .endTime ? 1800 : 0))
    }

    @Test("a tag id with no matching tag is dropped rather than rendered blank")
    func unknownFlowTagsAreDropped() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.load()

        // The fixture's flow carries tags 3 and 4; only 3 exists.
        #expect(harness.store.flow.tags == [3, 4])
        #expect(harness.store.flowTags.map(\.id) == [3])
    }

    // MARK: - Flow actions

    @Test("#75: starting a flow posts flow/new and re-reads the day")
    func startFlowPostsAndRefreshes() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.startFlow(bucketId: 1)

        #expect(harness.requestPaths.contains("/api/flow/new"))
        // The server also banks an entry when something was running, so local
        // patching would be a guess — the store re-reads instead.
        #expect(harness.requests(to: "/api/flow/current").count == 1)
        #expect(harness.store.actionError == nil)
    }

    @Test("#75: stopping posts flow/stop")
    func stopFlowPosts() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.stopFlow()

        #expect(harness.requestPaths.contains("/api/flow/stop"))
    }

    @Test("#75: splitting posts flow/split")
    func splitFlowPosts() async throws {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowRunning)
        defer { harness.finish() }

        await harness.store.splitFlow(at: Date(timeIntervalSince1970: 1_770_012_000), bucketId: 2)

        let split = try #require(harness.requests(to: "/api/flow/split").first)
        #expect(try #require(split.jsonBody)["splitTimestamp"] as? Int == 1_770_012_000)
    }

    @Test("a rejected action surfaces the server's message")
    func surfacesActionResultMessage() async {
        let harness = TrackingHarness { request, _ in
            request.stubPath == "/api/flow/new"
                ? TrackingStub.rejection("Could not start flow")
                : TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { harness.finish() }

        await harness.store.startFlow(bucketId: 99)

        // HTTP 200 with Success=false is the API's normal way to reject an
        // action, so it must not read as success.
        #expect(harness.store.actionError == "Could not start flow")
    }

    @Test("a refused action re-reads the flow, so a timer stopped elsewhere goes away")
    func refusalRefreshes() async {
        let mode = ResponseMode()
        let harness = TrackingHarness { request, _ in
            if request.stubPath == "/api/flow/split" {
                return TrackingStub.rejection("Could not split flow")
            }
            // Running when the screen loaded; stopped on the web since.
            let flow = mode.isFailing ? Fixtures.currentFlowIdle : Fixtures.currentFlowRunning
            return TrackingStub.read(request, flowJSON: flow)
        }
        defer { harness.finish() }

        await harness.store.load()
        #expect(harness.store.flow.isRunning)

        mode.startFailing()
        await harness.store.splitFlow(at: Date(timeIntervalSince1970: 1_770_012_000), bucketId: 2)

        #expect(harness.store.actionError == "Could not split flow")
        #expect(!harness.store.flow.isRunning)
    }

    @Test("a thrown error is reported in the user's terms, not the API's")
    func surfacesTransportError() async {
        let harness = TrackingHarness { request, _ in
            if request.stubPath == "/api/flow/stop" {
                throw URLError(.timedOut)
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
        }
        defer { harness.finish() }

        await harness.store.stopFlow()

        #expect(harness.store.actionError == APIError.transport(code: .timedOut).userMessage)
    }

    // MARK: - Recents (#76)

    @Test("#76: starting a flow moves its bucket to the front of the picker")
    func startingRecordsARecent() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.startFlow(bucketId: 2)

        #expect(harness.store.orderedBuckets.first?.id == 2)
    }

    @Test("#76: a rejected start doesn't pollute the recents")
    func rejectedStartIsNotRecorded() async {
        let harness = TrackingHarness { request, _ in
            request.stubPath == "/api/flow/new"
                ? TrackingStub.rejection("Could not start flow")
                : TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { harness.finish() }

        // Loaded first, as the Track tab is: a load seeds the recents from
        // today's entries, and the refusal re-reads.
        await harness.store.load()
        let before = BucketRecents(defaults: harness.defaults).ids

        await harness.store.startFlow(bucketId: 2)

        #expect(BucketRecents(defaults: harness.defaults).ids == before)
    }
}

@MainActor
@Suite("Network monitor")
struct NetworkMonitorTests {
    @Test("starts optimistic so a cold launch doesn't flash an offline banner")
    func startsOnline() {
        #expect(NetworkMonitor().isOnline)
    }

    @Test("only a genuine offline → online transition counts as a reconnect")
    func countsReconnects() {
        let monitor = NetworkMonitor()

        monitor.apply(isOnline: true)
        #expect(monitor.reconnectCount == 0)

        monitor.apply(isOnline: false)
        monitor.apply(isOnline: false)
        monitor.apply(isOnline: true)

        // Two disconnections in a row both land on `true`, which is why the
        // resync trigger is a counter and not the boolean itself.
        #expect(monitor.isOnline)
        #expect(monitor.reconnectCount == 1)
    }
}
