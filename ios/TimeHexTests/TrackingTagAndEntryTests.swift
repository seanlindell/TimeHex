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

    @Test("an adjust that leaves tags unchanged omits newTags")
    func adjustUnchangedTagsOmitsNewTags() async throws {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(bucketId: 1, tagIds: [3, 4]))
        defer { harness.finish() }

        await harness.store.load()
        let opened = harness.store.flow
        // Same tag set in a different order; only the description changed.
        await harness.store.adjustFlow(bucketId: 1, description: "Updated", tagIds: [4, 3], observed: opened)

        let replace = try #require(harness.requests(to: "/api/flow/replace").first)
        let body = try #require(replace.jsonBody)
        #expect(!body.keys.contains("newTags"))
        #expect(body["expectedFlowId"] as? Int == 12)
        #expect(body["description"] as? String == "Updated")
    }

    @Test("an adjust that changes tags sends the full newTags list")
    func adjustChangedTagsSendsNewTags() async throws {
        let harness = TrackingHarness(flowJSON: TrackingStub.runningFlow(bucketId: 1, tagIds: [3]))
        defer { harness.finish() }

        await harness.store.load()
        let opened = harness.store.flow
        await harness.store.adjustFlow(bucketId: 1, description: "Updated", tagIds: [], observed: opened)

        let replace = try #require(harness.requests(to: "/api/flow/replace").first)
        let body = try #require(replace.jsonBody)
        #expect(body["newTags"] as? [Int] == [])
    }

    @Test("tag pruning keeps selections while the catalog is loading and drops deleted tags once loaded")
    func tagPruningRespectsCatalogVersion() {
        let focus = Tag(id: 3, name: "focus", code: "FOCU", color: "#8b5cf6", userId: 7)
        let urgent = Tag(id: 4, name: "urgent", code: "URGT", color: "#ef4444", userId: 7)

        // Catalog still loading (version 0, empty list) must not wipe the selection.
        #expect(TagPickerView.prunedSelection([3, 4], available: [], catalogVersion: 0) == [3, 4])

        // Catalog loaded without tag 4 drops only the deleted tag.
        #expect(TagPickerView.prunedSelection([3, 4], available: [focus], catalogVersion: 1) == [3])

        // Catalog loaded with both tags keeps both.
        #expect(TagPickerView.prunedSelection([3, 4], available: [focus, urgent], catalogVersion: 1) == [3, 4])

        // Deleting the last tag leaves an empty loaded catalog and clears the selection.
        #expect(TagPickerView.prunedSelection([3], available: [], catalogVersion: 2).isEmpty)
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
        let result = await harness.store.createEntry(draft)

        #expect(result.success)
        let create = try #require(harness.requests(to: "/api/entry/create").first)
        #expect(try #require(create.jsonBody)["endTime"] as? Int == 1_770_003_600)
    }

    @Test("#78: a draft the server would reject never leaves the device")
    func invalidDraftIsRefusedLocally() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        // No bucket chosen — `entry/create` answers this with a developer-facing
        // "Could not create entry", so the store says it better itself.
        let result = await harness.store.createEntry(.newEntry(previousEnd: nil))

        #expect(harness.api.requestCount == 0)
        #expect(!result.success)
        #expect(result.message == "Choose a bucket.")
    }

    @Test("#78: a validation failure from the server reaches the user")
    func surfacesCreateRejection() async {
        let harness = TrackingHarness { request, attempt in
            request.stubPath == "/api/entry/create" && attempt == 0
                ? TrackingStub.rejection("Could not create entry")
                : TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { harness.finish() }

        var draft = EntryDraft.newEntry(previousEnd: nil)
        draft.bucketId = 1
        let result = await harness.store.createEntry(draft)

        #expect(!result.success)
        #expect(!result.isUnconfirmed)
        #expect(result.message == "Could not create entry")
        #expect(harness.store.actionError == nil)

        draft.description = "Corrected"
        let retry = await harness.store.createEntry(draft)
        #expect(retry.success)
        #expect(harness.requests(to: "/api/entry/create").last?.jsonBody?["description"] as? String == "Corrected")
    }

    @Test("Connection setup failures allow direct retry", arguments: [
        URLError.Code.cannotFindHost, .dnsLookupFailed, .cannotConnectToHost, .notConnectedToInternet,
        .dataNotAllowed, .secureConnectionFailed, .serverCertificateUntrusted,
    ])
    func createConnectionFailure(code: URLError.Code) async {
        let harness = TrackingHarness { _, _ in throw URLError(code) }
        defer { harness.finish() }
        var draft = EntryDraft.newEntry(previousEnd: nil)
        draft.bucketId = 1
        let result = await harness.store.createEntry(draft)
        #expect(!result.success)
        #expect(!result.isUnconfirmed)
        #expect(result.message == APIError.transport(code: code).userMessage)
        #expect(harness.api.requestCount == 1)
    }

    @Test("A lost create response requires confirmation before retrying, unlike a local offline refusal")
    func unconfirmedCreate() async {
        let harness = TrackingHarness(online: false) { request, _ in
            if request.stubPath == "/api/entry/create" {
                throw URLError(.timedOut)
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { harness.finish() }
        var draft = EntryDraft.newEntry(previousEnd: nil)
        draft.bucketId = 1
        let offline = await harness.store.createEntry(draft)
        #expect(!offline.success)
        #expect(!offline.isUnconfirmed)
        #expect(harness.api.requestCount == 0)

        harness.connectivity.isOnline = true
        let timeout = await harness.store.createEntry(draft)
        #expect(!timeout.success)
        #expect(timeout.isUnconfirmed)
        #expect(timeout.message.contains("couldn't confirm"))
        #expect(harness.requests(to: "/api/entry/create").count == 1)
        #expect(harness.requestPaths.contains("/api/entry/today"))
    }

    @Test("Edit and delete failures stay in the editor, with a fallback for an empty message")
    func entryRefusals() async {
        let harness = TrackingHarness { request, _ in
            switch request.stubPath {
            case "/api/entry/edit": TrackingStub.rejection("Entry changed")
            case "/api/entry/delete": TrackingStub.rejection("")
            default: TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
            }
        }
        defer { harness.finish() }
        await harness.store.load()
        let entry = harness.store.entries[0]
        var draft = EntryDraft(entry: entry)
        draft.description = "Edited"
        let edit = await harness.store.updateEntry(entry, to: draft)
        #expect(!edit.success)
        #expect(edit.message == "Entry changed")
        let deletion = await harness.store.deleteEntry(id: entry.id)
        #expect(!deletion.success)
        #expect(deletion.message == "Couldn't delete the entry.")
        #expect(harness.store.actionError == nil)
    }

    @Test("#77: editing, splitting, and deleting hit their endpoints")
    func entryMutations() async {
        let harness = TrackingHarness(flowJSON: Fixtures.currentFlowIdle)
        defer { harness.finish() }

        await harness.store.load()
        let entry = harness.store.entries[0]

        var draft = EntryDraft(entry: entry)
        draft.description = "Edited"
        let edit = await harness.store.updateEntry(entry, to: draft)
        #expect(edit.success)
        await harness.store.splitEntry(id: entry.id, at: entry.startDate.addingTimeInterval(60))
        let deletion = await harness.store.deleteEntry(id: entry.id)
        #expect(deletion.success)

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
        _ = await harness.store.updateEntry(entry, to: draft)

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
        let edit = await harness.store.updateEntry(entry, to: EntryDraft(entry: entry))

        #expect(edit.success)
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
        let edit = await harness.store.updateEntry(entry, to: draft)

        // The editor shows the refusal inline (#268), not the Track alert.
        #expect(!edit.success)
        #expect(edit.message == message)
        #expect(harness.store.actionError == nil)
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
