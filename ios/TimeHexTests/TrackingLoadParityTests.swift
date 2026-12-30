//
//  TrackingLoadParityTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Regression tests for #368: Track loading order, stop fallback, and catalog recovery.
@MainActor
@Suite("Tracking load & stop parity (#368)")
struct TrackingLoadParityTests {
    @Test("an in-app stop clears the flow and snapshot even when the follow-up refresh fails")
    func stopClearsTimerWhenRefreshFails() async {
        let stopConfirmed = ResponseMode()
        let harness = TrackingHarness { request, _ in
            if request.stubPath == "/api/flow/stop" {
                stopConfirmed.startFailing()
                return (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
            }
            if stopConfirmed.isFailing, request.stubPath == "/api/flow/current" {
                return (.stub(status: 503), Data())
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
        }
        defer { harness.finish() }

        await harness.store.load()
        #expect(harness.store.flow.isRunning)
        #expect(harness.snapshots.load()?.flow != nil)

        await harness.store.stopFlow()

        #expect(harness.store.actionError == nil)
        #expect(harness.store.loadError != nil)
        #expect(!harness.store.flow.isRunning)
        #expect(harness.snapshots.load()?.flow == nil)
    }

    @Test("a Track load applies and publishes a switched flow even when today's entries fail")
    func loadShowsSwitchedFlowWhenEntriesFail() async {
        let switched = ResponseMode()
        let switchedFlow = TrackingStub.runningFlow(bucketId: 2)
            .replacingOccurrences(of: "\"Id\": 12", with: "\"Id\": 13")
            .replacingOccurrences(of: "Deep Work", with: "Meetings")
        let harness = TrackingHarness { request, _ in
            if switched.isFailing {
                switch request.stubPath {
                case "/api/flow/current":
                    return (.stub(status: 200), Fixtures.data(switchedFlow))
                case "/api/entry/today":
                    return (.stub(status: 503), Data())
                default:
                    break
                }
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
        }
        defer { harness.finish() }

        await harness.store.load()
        switched.startFailing()
        await harness.store.refresh()

        #expect(harness.store.loadError != nil)
        #expect(harness.store.flow.id == 13)
        #expect(harness.store.flow.timeBucketName == "Meetings")
        #expect(harness.snapshots.load()?.flow?.bucketName == "Meetings")
    }

    @Test("a Track load applies and publishes the flow even when the catalog fails")
    func loadShowsFlowWhenCatalogFails() async {
        let harness = TrackingHarness { request, _ in
            if request.stubPath == "/api/tag/all" {
                return (.stub(status: 503), Data())
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
        }
        defer { harness.finish() }

        await harness.store.load()

        #expect(harness.store.loadError != nil)
        #expect(harness.store.flow.isRunning)
        #expect(harness.snapshots.load()?.flow?.bucketName == "Deep Work")
        #expect(harness.store.catalogStale)
        #expect(harness.store.catalogVersion == 0)
    }

    @Test("a Track load keeps the catalog when the flow read fails")
    func loadKeepsCatalogWhenFlowFails() async {
        let harness = TrackingHarness { request, _ in
            if request.stubPath == "/api/flow/current" {
                return (.stub(status: 503), Data())
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
        }
        defer { harness.finish() }

        await harness.store.load()

        #expect(harness.store.loadError != nil)
        #expect(harness.store.buckets.map(\.id) == [1, 2])
        #expect(harness.store.tags.map(\.id) == [3])
        #expect(!harness.store.hasLoaded)
        #expect(harness.store.catalogVersion == 1)
    }

    @Test("a Track load waiting on today's entries does not put back a timer stopped meanwhile")
    func loadWaitingOnEntriesDoesNotOverwriteStop() async {
        let entriesReached = DispatchSemaphore(value: 0)
        let releaseEntries = DispatchSemaphore(value: 0)
        let harness = TrackingHarness(concurrent: true) { request, _ in
            if request.stubPath == "/api/entry/today" {
                entriesReached.signal()
                _ = releaseEntries.wait(timeout: .now() + 10)
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
        }
        defer {
            releaseEntries.signal()
            harness.finish()
        }

        let loadTask = Task { await harness.store.load() }
        #expect(await wait(for: entriesReached))
        for _ in 0 ..< 50 where harness.snapshots.load()?.flow == nil {
            try? await Task.sleep(for: .milliseconds(10))
        }
        #expect(harness.snapshots.load()?.flow != nil)

        // Stopped from a widget or Live Activity while today's entries are still loading.
        await TrackingSync.publish(flow: nil, store: harness.snapshots)
        releaseEntries.signal()
        await loadTask.value

        #expect(harness.store.loadError == nil)
        #expect(harness.snapshots.load()?.flow == nil)
        #expect(harness.snapshots.load()?.quickStartBuckets.isEmpty == false)
    }

    @Test("ensureCatalogLoaded recovers a stale catalog without duplicating an in-flight load")
    func ensureCatalogLoadedRecoversWithoutDuplicating() async {
        let tagsReached = DispatchSemaphore(value: 0)
        let releaseTags = DispatchSemaphore(value: 0)
        let failTags = ResponseMode()
        failTags.startFailing()
        let holdTags = ResponseMode()
        let harness = TrackingHarness(concurrent: true) { request, _ in
            if request.stubPath == "/api/tag/all" {
                if holdTags.isFailing {
                    tagsReached.signal()
                    _ = releaseTags.wait(timeout: .now() + 10)
                    return (.stub(status: 200), Fixtures.data(Fixtures.tags))
                }
                if failTags.isFailing {
                    return (.stub(status: 503), Data())
                }
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer {
            releaseTags.signal()
            harness.finish()
        }

        await harness.store.load()
        #expect(harness.store.catalogStale)
        #expect(harness.store.catalogVersion == 0)

        holdTags.startFailing()
        let inFlight = Task { await harness.store.ensureCatalogLoaded() }
        #expect(await wait(for: tagsReached))
        let requestsDuringLoad = harness.requests(to: "/api/tag/all").count
        await harness.store.ensureCatalogLoaded()
        #expect(harness.requests(to: "/api/tag/all").count == requestsDuringLoad)

        releaseTags.signal()
        await inFlight.value

        #expect(!harness.store.catalogStale)
        #expect(harness.store.catalogVersion == 1)
        #expect(harness.store.tags.map(\.id) == [3])

        let countAfterFresh = harness.api.requestCount
        await harness.store.ensureCatalogLoaded()
        #expect(harness.api.requestCount == countAfterFresh)
    }

    @Test("tag pruning keeps selections while the catalog is loading and drops deleted tags once loaded")
    func tagPruningRespectsCatalogVersion() {
        let focus = Tag(id: 3, name: "focus", code: "FOCU", color: "#8b5cf6", userId: 7)
        let urgent = Tag(id: 4, name: "urgent", code: "URGT", color: "#ef4444", userId: 7)

        #expect(TagPickerView.prunedSelection([3, 4], available: [], catalogVersion: 0) == [3, 4])
        #expect(TagPickerView.prunedSelection([3, 4], available: [focus], catalogVersion: 1) == [3])
        #expect(TagPickerView.prunedSelection([3, 4], available: [focus, urgent], catalogVersion: 1) == [3, 4])
        #expect(TagPickerView.prunedSelection([3], available: [], catalogVersion: 2).isEmpty)
    }

    @Test("pruning a deleted tag updates both entry draft and baseline so saving succeeds")
    func prunedEntryDraftBaselinePreservesSave() {
        let focus = Tag(id: 3, name: "focus", code: "FOCU", color: "#8b5cf6", userId: 7)
        let entry = Entry(
            id: 41,
            startTime: 1_770_000_000,
            endTime: 1_770_003_600,
            description: "Before",
            timeBucketId: 1,
            timeBucketName: "Deep Work",
            timeBucketCode: "DW",
            timeBucketColor: "#22c55e",
            tags: [
                EntryTag(id: 3, name: "focus", code: "FOCU", color: "#8b5cf6"),
                EntryTag(id: 4, name: "urgent", code: "URGT", color: "#ef4444"),
            ]
        )

        var draft = EntryDraft(entry: entry)
        draft.description = "After"
        draft.pruneDeletedTags(available: [focus], catalogVersion: 1)

        let descEdit = draft.edit(from: entry)
        #expect(descEdit.description?.value == "After")
        #expect(descEdit.tagIds == nil)

        draft.tagIds = [3, 5]
        let tagEdit = draft.edit(from: entry)
        #expect(tagEdit.tagIds?.value == [3, 5])
        #expect(tagEdit.tagIds?.expected == [3])
    }

    @Test("pruning a deleted tag updates the observed flow baseline for tag sheet and adjust")
    func prunedFlowBaselinePreservesTagAndAdjustSaves() async throws {
        let focus = Tag(id: 3, name: "focus", code: "FOCU", color: "#8b5cf6", userId: 7)
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(bucketId: 1, tagIds: [3]))
        defer { harness.finish() }
        await harness.store.load()

        let opened = try JSONDecoder().decode(CurrentFlow.self, from: Fixtures.data(Fixtures.currentFlowRunning))
        let prunedObserved = opened.pruningTags(available: [focus], catalogVersion: 1)
        #expect(prunedObserved.tags == [3])

        await harness.store.setFlowTags([3, 5], observed: prunedObserved)
        #expect(harness.store.actionError == nil)
        #expect(harness.requests(to: "/api/flow/add-tag").count == 1)

        await harness.store.adjustFlow(bucketId: 1, description: "Updated", tagIds: [3], observed: prunedObserved)
        let replace = try #require(harness.requests(to: "/api/flow/replace").first)
        let body = try #require(replace.jsonBody)
        #expect(!body.keys.contains("newTags"))
    }
}
