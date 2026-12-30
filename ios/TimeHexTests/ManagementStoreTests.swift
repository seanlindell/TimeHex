//
//  ManagementStoreTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Canned responses for every read the management stores make.
nonisolated enum ManagementStub {
    static func read(_ request: URLRequest) -> (HTTPURLResponse, Data) {
        switch request.stubPath {
        case "/api/bucket/all": (.stub(status: 200), Fixtures.data(Fixtures.buckets))
        case "/api/bucket/alldeleted": (.stub(status: 200), Fixtures.data(Fixtures.deletedBuckets))
        case "/api/tag/all": (.stub(status: 200), Fixtures.data(Fixtures.tags))
        case "/api/goal/all": (.stub(status: 200), Fixtures.data(Fixtures.goals))
        case "/api/goal/5": (.stub(status: 200), Fixtures.data(Fixtures.editGoal))
        case "/api/goal/ranges/5": (.stub(status: 200), Fixtures.data(Fixtures.goalRanges))
        case "/api/goaloverride/2": (.stub(status: 200), Fixtures.data(Fixtures.goalOverride))
        default:
            request.stubPath.hasPrefix("/api/bucket/deleteimpact")
                ? (.stub(status: 200), Fixtures.data(Fixtures.bucketDeleteImpact))
                : (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
        }
    }

    /// The default responder, spelled out so each harness can default to it.
    static let everything: @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data) = { request, _ in
        read(request)
    }
}

/// A management store wired to a stubbed server, plus the catalog counter the
/// rest of the app watches for bucket/tag/goal changes.
@MainActor
struct ManagementHarness<Store> {
    let store: Store
    let api: StubbedAPI
    let catalog: CatalogRevision

    /// - Parameter make: builds the store out of the pieces the harness owns.
    init(
        online: Bool = true,
        respond: @escaping @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data) = ManagementStub.everything,
        make: (APIClient, any ConnectivityReporting, CatalogRevision) -> Store
    ) {
        let api = StubbedAPI(respond: respond)
        let catalog = CatalogRevision()
        self.api = api
        self.catalog = catalog
        store = make(api.client, StubConnectivity(isOnline: online), catalog)
    }

    var requestPaths: [String] {
        api.requests.map(\.stubPath)
    }

    func finish() {
        api.finish()
    }
}

@Suite("Bucket management store")
@MainActor
struct BucketManagementStoreTests {
    private func harness(
        online: Bool = true,
        respond: @escaping @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data) = ManagementStub.everything
    ) -> ManagementHarness<BucketManagementStore> {
        ManagementHarness(online: online, respond: respond) { client, connectivity, catalog in
            BucketManagementStore(client: client, connectivity: connectivity, catalog: catalog)
        }
    }

    @Test("a permanent delete checks the selected bucket on demand")
    func load() async {
        let harness = harness()
        defer { harness.finish() }

        await harness.store.load()

        #expect(harness.store.active.map(\.id) == [1, 2])
        #expect(harness.store.deleted.map(\.id) == [9])
        #expect(harness.store.deleteImpacts.isEmpty)
        #expect(await harness.store.prepareErase(id: 9))
        #expect(harness.store.deleteImpacts[9] == BucketDeleteImpact(entryCount: 12, hasRunningTimer: false))
        #expect(harness.store.hasLoaded)
        #expect(harness.store.loadError == nil)
    }

    @Test("erasing a bucket knows about its running timer and warns about it")
    func eraseRunningTimerImpact() async {
        let harness = harness { request, _ in
            if request.stubPath == "/api/bucket/deleteimpact/9" {
                return (.stub(status: 200), Data(#"{"EntryCount":0,"HasRunningTimer":true}"#.utf8))
            }
            return ManagementStub.read(request)
        }
        defer { harness.finish() }

        await harness.store.load()

        #expect(await harness.store.prepareErase(id: 9))
        #expect(harness.store.deleteImpacts[9] == BucketDeleteImpact(entryCount: 0, hasRunningTimer: true))

        let bucket = Bucket(id: 9, name: "Old Project", code: "OLD", color: "#f97316", userId: 7, deleted: true)
        let runningWarning = BucketManagementView.eraseWarning(
            for: bucket,
            impact: BucketDeleteImpact(entryCount: 0, hasRunningTimer: true)
        )
        #expect(runningWarning.contains("A timer is running on Old Project. It will be deleted without saving an entry."))
        #expect(runningWarning.contains("0 entries"))

        let idleWarning = BucketManagementView.eraseWarning(
            for: bucket,
            impact: BucketDeleteImpact(entryCount: 1, hasRunningTimer: false)
        )
        #expect(!idleWarning.contains("timer is running"))
        #expect(idleWarning.contains("1 entry"))
    }

    @Test("a successful write re-reads and bumps the catalog")
    func writeRefreshes() async {
        let harness = harness()
        defer { harness.finish() }

        let created = await harness.store.create(name: "Reading", code: "READ", colorHex: "#f59e0b")

        #expect(created)
        #expect(harness.requestPaths.contains("/api/bucket/create"))
        // The lists reload rather than being patched: a delete moves a bucket
        // between them, and only the server knows what happened.
        #expect(harness.requestPaths.contains("/api/bucket/all"))
        #expect(harness.catalog.value == 1)
    }

    @Test("a rejected write surfaces the server's message and doesn't bump")
    func rejectedWrite() async {
        let harness = harness { request, _ in
            request.stubPath == "/api/bucket/edit"
                ? TrackingStub.rejection("Bucket not found or not authorized")
                : ManagementStub.read(request)
        }
        defer { harness.finish() }

        let opened = Bucket(id: 4, name: "Old", code: "OLD", color: "#000000", userId: 7, deleted: false)
        let saved = await harness.store.update(opened, name: "Gone", code: "GONE", colorHex: "#000000")

        #expect(!saved)
        #expect(harness.store.actionError == "Bucket not found or not authorized")
        #expect(harness.catalog.value == 0)
    }

    @Test("#316: a rename sends only the name, and an unchanged save sends nothing")
    func editSendsOnlyChangedFields() async throws {
        let harness = harness()
        defer { harness.finish() }
        let opened = Bucket(id: 4, name: "Deep Work", code: "DEEP", color: "#22c55e", userId: 7, deleted: false)

        #expect(await harness.store.update(opened, name: "Deep Work", code: "DEEP", colorHex: "#22c55e"))
        #expect(!harness.requestPaths.contains("/api/bucket/edit"))

        #expect(await harness.store.update(opened, name: "Focus", code: "DEEP", colorHex: "#22c55e"))
        let edit = try #require(harness.api.requests.first { $0.stubPath == "/api/bucket/edit" })
        #expect(try #require(edit.jsonBody).keys.sorted() == ["id", "name"])
    }

    @Test("writes are refused offline rather than dropped")
    func offlineWrite() async {
        let harness = harness(online: false)
        defer { harness.finish() }

        let deleted = await harness.store.delete(id: 1)

        #expect(!deleted)
        #expect(harness.store.actionError?.contains("offline") == true)
        #expect(harness.api.requests.isEmpty)
        #expect(harness.catalog.value == 0)
        #expect(!harness.store.canEdit)
    }

    @Test("a failed load keeps the last good lists on screen")
    func failedLoadKeepsData() async {
        let mode = ResponseMode()
        let harness = harness { request, _ in
            if mode.isFailing {
                throw URLError(.notConnectedToInternet)
            }
            return ManagementStub.read(request)
        }
        defer { harness.finish() }

        await harness.store.load()
        mode.startFailing()
        await harness.store.load()

        #expect(harness.store.active.map(\.id) == [1, 2])
        #expect(harness.store.loadError?.isOffline == true)
        #expect(harness.store.isOffline)
    }
}

@Suite("Tag management store")
@MainActor
struct TagManagementStoreTests {
    @Test("deleting a tag reloads the list and bumps the catalog")
    func deleteTag() async {
        let harness = ManagementHarness { client, connectivity, catalog in
            TagManagementStore(client: client, connectivity: connectivity, catalog: catalog)
        }
        defer { harness.finish() }

        await harness.store.load()
        #expect(harness.store.tags.map(\.id) == [3])

        let deleted = await harness.store.delete(id: 3)

        #expect(deleted)
        #expect(harness.requestPaths.filter { $0 == "/api/tag/all" }.count == 2)
        #expect(harness.catalog.value == 1)
    }

    @Test("#316: a recolor sends only the color, and an unchanged save sends nothing")
    func editSendsOnlyChangedFields() async throws {
        let harness = ManagementHarness { client, connectivity, catalog in
            TagManagementStore(client: client, connectivity: connectivity, catalog: catalog)
        }
        defer { harness.finish() }
        let opened = Tag(id: 3, name: "focus", code: "FOCU", color: "#8b5cf6", userId: 7)

        #expect(await harness.store.update(opened, name: "focus", code: "FOCU", colorHex: "#8b5cf6"))
        #expect(!harness.requestPaths.contains("/api/tag/edit"))

        #expect(await harness.store.update(opened, name: "focus", code: "FOCU", colorHex: "#22c55e"))
        let edit = try #require(harness.api.requests.first { $0.stubPath == "/api/tag/edit" })
        let body = try #require(edit.jsonBody)
        #expect(body.keys.sorted() == ["color", "id"])
        #expect(body["color"] as? String == "#22c55e")
    }
}

@Suite("Goal management store")
@MainActor
struct GoalManagementStoreTests {
    private func harness(
        respond: @escaping @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data) = ManagementStub.everything
    ) -> ManagementHarness<GoalManagementStore> {
        ManagementHarness(respond: respond) { client, connectivity, catalog in
            GoalManagementStore(client: client, connectivity: connectivity, catalog: catalog)
        }
    }

    @Test("a load brings the goals and both bucket lists")
    func load() async {
        let harness = harness()
        defer { harness.finish() }

        await harness.store.load()

        #expect(harness.store.goals.map(\.id) == [5, 6])
        // Deleted buckets are offered too: a goal may still count time from one.
        #expect(harness.store.selectableBuckets.map(\.id) == [1, 2, 9])
        #expect(harness.store.bucket(id: 9)?.deleted == true)
    }

    @Test("a goal's draft merges its fields with its ranges")
    func draft() async throws {
        let harness = harness()
        defer { harness.finish() }

        let draft = try #require(await harness.store.draft(forGoal: 5))

        #expect(draft.name == "Focus time")
        #expect(draft.weight == 1.5)
        #expect(draft.buckets == [1, 2])
        #expect(draft.shape == .weekdayWeekend)
        #expect(draft.ranges.map(\.minimum) == [7200, 1800])
    }

    @Test("a goal that no longer exists gives no draft rather than an error")
    func missingGoal() async throws {
        // Editing a goal replaces it with a new id, so a stale id is routine.
        let harness = harness { request, _ in
            request.stubPath == "/api/goal/99"
                ? (.stub(status: 200), Data("null".utf8))
                : ManagementStub.read(request)
        }
        defer { harness.finish() }

        #expect(try await harness.store.draft(forGoal: 99) == nil)
    }

    @Test("the catalog loads on demand for screens that skipped the goal list")
    func loadIfNeeded() async {
        let harness = harness()
        defer { harness.finish() }

        // The Goals tab pushes the editor without ever loading this store, and
        // an editor with no buckets can't save a goal — a goal needs one.
        await harness.store.loadIfNeeded()
        #expect(harness.store.selectableBuckets.map(\.id) == [1, 2, 9])

        let requestsAfterFirst = harness.api.requestCount
        await harness.store.loadIfNeeded()
        #expect(harness.api.requestCount == requestsAfterFirst)
    }

    @Test("a rejected override shows the reason from ResponseObject")
    func rejectedOverride() async {
        let harness = harness { request, _ in
            request.stubPath == "/api/goaloverride/create"
                ? (.stub(status: 200), Fixtures.data(Fixtures.goalOverrideRejected))
                : ManagementStub.read(request)
        }
        defer { harness.finish() }

        let created = await harness.store.createOverride(
            GoalOverrideInput(timeGoalId: 5, date: "2026-08-01", minimum: nil, maximum: nil, reason: "Trip")
        )

        #expect(!created)
        // Not "Could not create goal override", which is the developer-facing
        // `Message` every other endpoint would have surfaced.
        #expect(harness.store.actionError == "An override already exists for this goal on this day.")
        #expect(harness.catalog.value == 0)
    }

    @Test("an override's goal name is fetched when the active list doesn't have it")
    func goalNameForRetiredVersion() async {
        let harness = harness()
        defer { harness.finish() }

        await harness.store.load()

        // In the list: answered without a request.
        let requestsBefore = harness.api.requestCount
        #expect(await harness.store.goalName(id: 5) == "Focus time")
        #expect(harness.api.requestCount == requestsBefore)

        // Not in the list — an override outlives the goal version it was made
        // for, so this has to fall back to `goal/[id]`.
        _ = await harness.store.goalName(id: 99)
        #expect(harness.requestPaths.contains("/api/goal/99"))
    }

    @Test("a failed override read is an error, not an empty override")
    func failedOverrideRead() async {
        let harness = harness { request, _ in
            if request.stubPath == "/api/goaloverride/2" {
                throw URLError(.notConnectedToInternet)
            }
            return ManagementStub.read(request)
        }
        defer { harness.finish() }

        // The editor has to be able to tell this apart from "there is nothing
        // to load". The override exists — its id came from the day report — so
        // a form that fell back to defaults would overwrite its date and limits
        // on the next save.
        await #expect(throws: APIError.self) {
            try await harness.store.override(id: 2)
        }
    }

    @Test("an override the account doesn't own reads as nil, not a blank one")
    func missingOverride() async throws {
        let harness = harness { request, _ in
            request.stubPath == "/api/goaloverride/99"
                ? (.stub(status: 200), Data("null".utf8))
                : ManagementStub.read(request)
        }
        defer { harness.finish() }

        #expect(try await harness.store.override(id: 99) == nil)
    }

    @Test("saving a goal reloads the list, because the id changes server-side")
    func saveReloads() async {
        let harness = harness()
        defer { harness.finish() }

        let draft = GoalDraft(name: "Focus", code: "FOCU", colorHex: "#22c55e", buckets: [1])
        let saved = await harness.store.update(id: 5, to: draft)

        #expect(saved)
        #expect(harness.requestPaths.contains("/api/goal/edit"))
        #expect(harness.requestPaths.contains("/api/goal/all"))
        #expect(harness.catalog.value == 1)
    }
}
