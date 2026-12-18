//
//  TrackingTagAndEntryTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Tag assignment on the running flow — #79.
///
/// Worth its own suite because no single endpoint can set an arbitrary tag
/// selection: `flow/add-tag` only adds, `flow/clear-tags` only removes
/// everything, and `flow/replace` can set a non-empty set but rewrites the
/// flow's bucket and description on the way through. These pin which one the
/// store picks for each shape of change.
@MainActor
@Suite("Flow tags")
struct FlowTagTests {
    @Test("adding a single tag uses flow/add-tag")
    func addingTagsUsesAddTag() async {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(tagIds: [3]))
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.setFlowTags([3, 4])

        let addCalls = harness.requests(to: "/api/flow/add-tag")
        #expect(addCalls.count == 1)
        // Only the new ones — re-adding tag 3 would be a wasted round trip.
        #expect(addCalls.compactMap { $0.jsonBody?["tagId"] as? Int } == [4])
        #expect(!harness.requestPaths.contains("/api/flow/replace"))
    }

    @Test("removing every tag uses flow/clear-tags")
    func clearingTagsUsesClearTags() async {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(tagIds: [3, 4]))
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.setFlowTags([])

        #expect(harness.requestPaths.contains("/api/flow/clear-tags"))
    }

    @Test("a partial removal falls back to the atomic flow/replace")
    func partialRemovalUsesReplace() async throws {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(bucketId: 2, tagIds: [3, 4]))
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.setFlowTags([3])

        let replace = try #require(harness.requests(to: "/api/flow/replace").first)
        let body = try #require(replace.jsonBody)
        #expect(body["newTags"] as? [Int] == [3])
        // Replace rewrites the whole flow, so the bucket and description it
        // already had have to be sent back or they're lost.
        #expect(body["timeBucketId"] as? Int == 2)
        #expect(body["description"] as? String == "Existing")
    }

    @Test("an unchanged selection doesn't call anything")
    func unchangedTagsAreANoOp() async {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(tagIds: [3, 4]))
        defer { harness.finish() }

        await harness.store.load()
        let afterLoad = harness.api.requestCount
        await harness.store.setFlowTags([4, 3])

        #expect(harness.api.requestCount == afterLoad)
    }

    @Test("tags can't be set on a flow that isn't running")
    func noFlowMeansNoCall() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.load()
        let afterLoad = harness.api.requestCount
        await harness.store.setFlowTags([3])

        #expect(harness.api.requestCount == afterLoad)
    }

    @Test("#75: clearing an adjusted flow's tags is a single flow/replace call")
    func adjustWithNoTagsClearsThem() async {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(tagIds: [3]))
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.adjustFlow(bucketId: 1, description: "Fixed", tagIds: [])

        // `flow/replace` treats an empty `newTags` as "remove them all", so no
        // separate clear-tags call is needed.
        #expect(harness.requestPaths.contains("/api/flow/replace"))
        #expect(!harness.requestPaths.contains("/api/flow/clear-tags"))
    }

    @Test("#75: adjusting with tags doesn't need the extra call")
    func adjustWithTagsIsOneCall() async {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(tagIds: [3]))
        defer { harness.finish() }

        await harness.store.load()
        await harness.store.adjustFlow(bucketId: 1, description: "Fixed", tagIds: [4])

        #expect(harness.requestPaths.contains("/api/flow/replace"))
        #expect(!harness.requestPaths.contains("/api/flow/clear-tags"))
    }
}

/// Today's entries — #77 and #78.
@MainActor
@Suite("Today's entries")
struct TodayEntryTests {
    @Test("#78: adding an entry posts entry/create")
    func createEntryPosts() async throws {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        var draft = EntryDraft.newEntry(previousEnd: nil, now: Date(timeIntervalSince1970: 1_770_003_600))
        draft.bucketId = 1
        await harness.store.createEntry(draft)

        let create = try #require(harness.requests(to: "/api/entry/create").first)
        #expect(try #require(create.jsonBody)["endTime"] as? Int == 1_770_003_600)
    }

    @Test("#78: a draft the server would reject never leaves the device")
    func invalidDraftIsRefusedLocally() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        // No bucket chosen — `entry/create` answers this with a developer-facing
        // "Could not create entry", so the store says it better itself.
        await harness.store.createEntry(.newEntry(previousEnd: nil))

        #expect(harness.api.requestCount == 0)
        #expect(harness.store.actionError != nil)
    }

    @Test("#78: a validation failure from the server reaches the user")
    func surfacesCreateRejection() async {
        let harness = TrackingHarness { request, _ in
            request.stubPath == "/api/entry/create"
                ? TrackingStub.rejection("Could not create entry")
                : TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { harness.finish() }

        var draft = EntryDraft.newEntry(previousEnd: nil)
        draft.bucketId = 1
        await harness.store.createEntry(draft)

        #expect(harness.store.actionError == "Could not create entry")
    }

    @Test("#77: editing, splitting, and deleting hit their endpoints")
    func entryMutations() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.load()
        let entry = harness.store.entries[0]

        var draft = EntryDraft(entry: entry)
        draft.description = "Edited"
        await harness.store.updateEntry(entry, to: draft)
        await harness.store.splitEntry(id: entry.id, at: entry.startDate.addingTimeInterval(60))
        await harness.store.deleteEntry(id: entry.id)

        #expect(Set(harness.requestPaths).isSuperset(of: [
            "/api/entry/edit",
            "/api/entry/split",
            "/api/entry/delete",
        ]))
    }

    @Test("#77: a tag edit sends the entry's whole new tag set, not a delta")
    func editSendsAllTags() async throws {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.load()
        let entry = harness.store.entries[0]
        var draft = EntryDraft(entry: entry)
        draft.tagIds = [3, 9]
        await harness.store.updateEntry(entry, to: draft)

        let edit = try #require(harness.requests(to: "/api/entry/edit").first)
        let body = try #require(edit.jsonBody)
        // `newTags`, when sent, replaces the set outright.
        #expect(body["newTags"] as? [Int] == [3, 9])
        #expect(body["expectedTags"] as? [Int] == [3])
    }

    @Test("#316: saving an unchanged entry sends nothing")
    func unchangedEditSendsNothing() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.load()
        let entry = harness.store.entries[0]
        await harness.store.updateEntry(entry, to: EntryDraft(entry: entry))

        #expect(harness.requests(to: "/api/entry/edit").isEmpty)
        #expect(harness.store.actionError == nil)
    }

    @Test("#316: a conflict shows the server's message and re-reads the entries")
    func conflictReloads() async {
        let message = "This entry was changed on another device since you opened it. Reload it to see the change, then edit again."
        let harness = TrackingHarness { request, _ in
            request.stubPath == "/api/entry/edit"
                ? TrackingStub.rejection(message)
                : TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { harness.finish() }

        await harness.store.load()
        let entry = harness.store.entries[0]
        let readsBefore = harness.requests(to: "/api/entry/today").count
        var draft = EntryDraft(entry: entry)
        draft.description = "Edited here"
        await harness.store.updateEntry(entry, to: draft)

        #expect(harness.store.actionError == message)
        #expect(harness.requests(to: "/api/entry/today").count > readsBefore)
    }

    @Test("#78: the add form starts where the last entry ended")
    func lastEntryEndDrivesTheDefault() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.load()

        #expect(harness.store.lastEntryEnd == Date(timeIntervalSince1970: 1_770_012_345.6789))
    }
}
