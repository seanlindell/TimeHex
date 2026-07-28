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
        #expect(harness.store.trackedToday(asOf: now) == entriesTotal + 600)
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

        await harness.store.startFlow(bucketId: 2)

        #expect(BucketRecents(defaults: harness.defaults).ids.isEmpty)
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
