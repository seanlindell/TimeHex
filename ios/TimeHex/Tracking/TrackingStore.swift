//
//  TrackingStore.swift
//  TimeHex
//

import Foundation
import Observation

/// The domain outcome of a mutating call, flattened so callers can treat a
/// thrown `APIError` and an `ActionResult` with `Success == false` the same way.
nonisolated struct ActionOutcome {
    let success: Bool
    /// Developer-facing for most endpoints, but the closest thing to a
    /// validation message the API offers — see `TrackingStore.run`.
    let message: String

    static let ok = ActionOutcome(success: true, message: "")
}

extension ActionResult {
    var outcome: ActionOutcome {
        ActionOutcome(success: success, message: message)
    }
}

/// State and actions for the Track tab: the running flow, today's entries, and
/// the buckets and tags they are assigned from.
///
/// One store rather than one per screen because the objects move together — a
/// started flow changes today's list, a stopped flow becomes an entry in it — so
/// splitting them would only add cache-invalidation work.
///
/// The store never clears loaded data on a failed refresh. That is what makes
/// the offline state honest: the last good copy stays on screen, read-only,
/// instead of collapsing into an empty list.
@MainActor
@Observable
final class TrackingStore {
    // MARK: - State

    private(set) var flow: CurrentFlow = .idle
    /// Today's completed entries, oldest first (the server's order).
    private(set) var entries: [Entry] = []
    private(set) var buckets: [Bucket] = []
    private(set) var tags: [Tag] = []

    /// False until a load has succeeded once, so views can tell "nothing today"
    /// from "nothing fetched yet".
    private(set) var hasLoaded = false
    /// Set when a mutation is in flight, to disable the controls that would
    /// race it (a double-tapped Stop would 200 twice and stop nothing).
    private(set) var isMutating = false
    /// Why the last load failed, kept so the view can distinguish offline from
    /// a server problem. Cleared by the next successful load.
    private(set) var loadError: APIError?

    /// User-facing copy for a failed action, shown as an alert. Settable so the
    /// alert's dismissal can clear it.
    var actionError: String?

    private let client: APIClient
    private let connectivity: any ConnectivityReporting
    private let recents: BucketRecents
    private let snapshotStore: TrackingSnapshotStore

    init(
        client: APIClient,
        connectivity: any ConnectivityReporting,
        recents: BucketRecents = BucketRecents(),
        snapshotStore: TrackingSnapshotStore = TrackingSnapshotStore()
    ) {
        self.client = client
        self.connectivity = connectivity
        self.recents = recents
        self.snapshotStore = snapshotStore
    }

    // MARK: - Derived state

    /// True when the app knows it can't reach the server: either the path
    /// monitor says there's no route, or the last load failed for that reason.
    var isOffline: Bool {
        !connectivity.isOnline || loadError?.isOffline == true
    }

    /// Buckets in picker order — recently started first, then the rest by name.
    var orderedBuckets: [Bucket] {
        BucketOrdering.order(buckets, recentIds: recents.ids)
    }

    /// The running flow's tags, expanded from the ids `flow/current` returns.
    /// Ids with no matching tag are dropped rather than rendered as blanks.
    var flowTags: [Tag] {
        let byId = Dictionary(tags.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return flow.tags.compactMap { byId[$0] }
    }

    /// Everything tracked today, including the time the running flow has
    /// accumulated so far.
    func trackedToday(asOf now: Date = Date()) -> TimeInterval {
        entries.reduce(0) { $0 + $1.ownedDuration } + (flow.elapsed(asOf: now).map { max($0, 0) } ?? 0)
    }

    /// End of the most recent entry today, which is the sensible default start
    /// for a manually added one. Nil when today is still empty.
    var lastEntryEnd: Date? {
        entries.map(\.endDate).max()
    }

    // MARK: - Loading

    /// Full load: flow, entries, buckets, and tags. Used on appear and after
    /// sign-in.
    func load() async {
        await load(includingCatalog: true)
    }

    /// What pull-to-refresh and returning to the foreground call. Skips buckets
    /// and tags, which change far less often than the flow does.
    func refresh() async {
        await load(includingCatalog: buckets.isEmpty || tags.isEmpty)
    }

    private func load(includingCatalog: Bool) async {
        let claim = snapshotStore.claim() // before the reads; see `TrackingSnapshotStore`
        do {
            async let flowRequest = client.currentFlow()
            async let entriesRequest = client.todayEntries()

            if includingCatalog {
                async let bucketsRequest = client.buckets()
                async let tagsRequest = client.tags()
                (buckets, tags) = try await (bucketsRequest, tagsRequest)

                // Buckets are a spoken parameter ("start a *reading* flow"), and
                // Siri only offers the phrase once it has been handed the list.
                TimeHexShortcuts.refreshParameters()
            }

            (flow, entries) = try await (flowRequest, entriesRequest)

            // Seeded from today rather than left empty so a user who tracks on
            // the web still gets a sensibly ordered picker on first launch.
            recents.seedIfEmpty(with: entries.reversed().compactMap(\.timeBucketId))

            loadError = nil
            hasLoaded = true

            // Every read of the flow is also the moment to reconcile the
            // surfaces that can't read it for themselves: the Live Activity
            // ends here when the flow was stopped on the web, and the widgets
            // get a fresh cache to fall back on.
            await TrackingSync.publish(
                flow: TrackingSnapshot.Flow(flow),
                orderedBuckets: orderedBuckets, store: snapshotStore, claim: claim
            )
        } catch is CancellationError {
            // The view went away (a tab switch, a released pull-to-refresh).
        } catch let error as APIError {
            // Deliberately keeps `flow`, `entries`, `buckets`, and `tags`.
            loadError = error
        } catch {
            loadError = .transport(code: .unknown)
        }
    }

    // MARK: - Flow actions

    /// Starts tracking in `bucketId`. A running flow is closed into an entry
    /// first, so this doubles as "switch". No guard: whatever is running when
    /// the request lands is banked, even a timer switched on another device.
    func startFlow(bucketId: Int, description: String = "", tagIds: [Int] = []) async {
        let started = await run(fallback: "Couldn't start the timer.") {
            try await self.client.startFlow(
                bucketId: bucketId,
                description: description,
                tagIds: tagIds
            ).outcome
        }

        if started {
            recents.record(bucketId)
        }
    }

    /// Closes whatever flow is running into an entry, even one started on
    /// another device since the screen last refreshed.
    func stopFlow() async {
        await run(fallback: "Couldn't stop the timer.") {
            try await self.client.stopFlow().outcome
        }
    }

    /// Rewrites the running flow in place (wrong bucket, description or tags);
    /// nothing is banked. `observed` (the sheet's flow; the one on screen when
    /// nil) guards it: refused once that timer has stopped, switched or split.
    func adjustFlow(bucketId: Int, description: String, tagIds: [Int], observed: CurrentFlow? = nil) async {
        let expectedFlowId = (observed ?? flow).id
        let updated = await run(fallback: "Couldn't update the timer.") {
            // `flow/replace` replaces the whole tag set with `newTags`: an empty
            // list clears the tags, so a single call handles every selection.
            try await self.client.replaceFlow(
                bucketId: bucketId,
                description: description,
                tagIds: tagIds,
                expectedFlowId: expectedFlowId
            ).outcome
        }

        if updated {
            recents.record(bucketId)
        }
    }

    /// Banks everything up to `splitPoint` as an entry and keeps tracking from
    /// there, optionally in a different bucket.
    /// `observed` guards it as in `adjustFlow`.
    func splitFlow(
        at splitPoint: Date,
        bucketId: Int? = nil,
        description: String? = nil,
        observed: CurrentFlow? = nil
    ) async {
        let expectedStartTime = (observed ?? flow).startSeconds
        let split = await run(fallback: "Couldn't split the timer.") {
            try await self.client.splitFlow(
                at: splitPoint,
                bucketId: bucketId,
                description: description,
                expectedStartTime: expectedStartTime
            ).outcome
        }

        if split, let bucketId {
            recents.record(bucketId)
        }
    }

    /// Applies a whole tag selection to the running flow. Which endpoint does it depends on the delta, because none of them can do
    /// every case: `flow/add-tag` can only add, `flow/clear-tags` can only
    /// remove everything, and `flow/replace` can set an arbitrary non-empty set
    /// but rewrites the flow's bucket and description on the way through.
    /// `observed`: the flow the selection was made for; another one is refused.
    func setFlowTags(_ tagIds: [Int], observed: CurrentFlow? = nil) async {
        if let observed, !flow.isRunning || observed.id != flow.id {
            actionError = "The timer changed on another device, so its tags weren't changed."
            return
        }
        guard flow.isRunning else { return }

        let current = Set(flow.tags)
        let desired = Set(tagIds)
        guard current != desired else { return }

        let bucketId = flow.timeBucketId
        let description = flow.description ?? ""
        let expectedFlowId = flow.id

        await run(fallback: "Couldn't update the flow's tags.") {
            if desired.isEmpty {
                return try await self.client.clearFlowTags().outcome
            }

            if desired.isSuperset(of: current) {
                // Pure additions: cheapest path, and it can't disturb the
                // flow's bucket or description.
                for tagId in desired.subtracting(current).sorted() {
                    let result = try await self.client.addTagToFlow(tagId: tagId)
                    if !result.success {
                        return result.outcome
                    }
                }
                return .ok
            }

            // A removal alongside anything else needs the atomic replace, which
            // in turn needs a bucket to write back.
            guard let bucketId else {
                return ActionOutcome(success: false, message: "This flow has no bucket to update.")
            }
            return try await self.client.replaceFlow(
                bucketId: bucketId,
                description: description,
                tagIds: tagIds,
                expectedFlowId: expectedFlowId
            ).outcome
        }
    }

    // MARK: - Entry actions

    /// Adds a completed entry by hand.
    func createEntry(_ draft: EntryDraft) async {
        guard let bucketId = draft.bucketId, draft.isValid else {
            actionError = Self.invalidDraftMessage
            return
        }

        let created = await run(fallback: "Couldn't create the entry.") {
            try await self.client.createEntry(
                bucketId: bucketId,
                start: draft.start,
                end: draft.end,
                description: draft.description,
                tagIds: draft.tagIds
            ).outcome
        }

        if created {
            recents.record(bucketId)
        }
    }

    /// Edits an entry. The draft's tags replace the entry's tags outright, so it
    /// has to carry the full set the user chose.
    func updateEntry(id: Int, to draft: EntryDraft) async {
        guard let bucketId = draft.bucketId, draft.isValid else {
            actionError = Self.invalidDraftMessage
            return
        }

        await run(fallback: "Couldn't save the entry.") {
            try await self.client.editEntry(
                id: id,
                bucketId: bucketId,
                start: draft.start,
                end: draft.end,
                description: draft.description,
                tagIds: draft.tagIds
            ).outcome
        }
    }

    /// Backstop for a draft that reached the store despite `EntryDraft.isValid`
    /// gating the form — the server would reject it with a developer-facing
    /// message, so this says the same thing in the user's terms.
    private static let invalidDraftMessage = "An entry needs a bucket and an end time after its start time."

    func deleteEntry(id: Int) async {
        await run(fallback: "Couldn't delete the entry.") {
            try await self.client.deleteEntry(id: id).outcome
        }
    }

    /// Replaces an entry with two entries meeting at `splitPoint`.
    func splitEntry(id: Int, at splitPoint: Date) async {
        await run(fallback: "Couldn't split the entry.") {
            try await self.client.splitEntry(id: id, at: splitPoint).outcome
        }
    }

    // MARK: - Plumbing

    /// Runs a mutation and normalizes every way it can go wrong.
    ///
    /// Three of them, all of which have to reach the user as one alert: the
    /// request throws, the request succeeds but the action didn't
    /// (`Success == false`), or the app is offline and shouldn't try at all —
    /// there is no write queue until Phase 8, so a write made offline is simply
    /// refused rather than silently dropped.
    ///
    /// `ActionResult.Message` is developer-facing on most endpoints, but it is
    /// the only validation detail the API returns, so it is preferred over the
    /// generic fallback when the server bothered to send one.
    @discardableResult
    private func run(fallback: String, _ action: @escaping () async throws -> ActionOutcome) async -> Bool {
        guard connectivity.isOnline else {
            actionError = "You're offline. TimeHex can't save changes until you're back online."
            return false
        }

        isMutating = true
        defer { isMutating = false }

        do {
            let outcome = try await action()
            guard outcome.success else {
                actionError = outcome.message.isEmpty ? fallback : outcome.message
                // A refusal is often the server knowing better: the timer was
                // stopped or switched on the web, and splitting or stopping it
                // here is refused. Re-read, so the screen stops showing it.
                await refresh()
                return false
            }
        } catch let error as APIError {
            actionError = error.userMessage
            return false
        } catch {
            actionError = fallback
            return false
        }

        // Re-read rather than patching local state: several of these endpoints
        // change more than they were asked to (starting a flow also creates an
        // entry), and the server is the only thing that knows the result.
        await refresh()
        return true
    }
}
