//
//  TrackingStore.swift
//  TimeHex
//

import Foundation
import Observation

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

    /// False until a load has succeeded for the displayed day, so views can tell "nothing today"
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

    private var displayedDay: Date?

    /// A failed refresh can retain today's rows only within the same account day.
    func loadDay(startingAt day: Date) async {
        if let displayedDay, displayedDay != day {
            entries = []
            hasLoaded = false
        }
        displayedDay = day
        // Returning to Track or the foreground can reveal catalog edits from the web.
        await load()
    }

    private var catalogPending = true
    private(set) var changeCount = 0
    private var generation = 0

    func refresh() async {
        await load(includingCatalog: !hasLoaded || catalogPending)
    }

    private func load(includingCatalog: Bool) async {
        generation += 1
        let read = generation
        if includingCatalog {
            catalogPending = true
        }
        let claim = snapshotStore.claim() // before the reads; see `TrackingSnapshotStore`
        do {
            async let flowRequest = client.currentFlow()
            async let entriesRequest = client.todayEntries()

            if includingCatalog {
                async let bucketsRequest = client.buckets()
                async let tagsRequest = client.tags()
                let catalog = try await (bucketsRequest, tagsRequest)
                guard read == generation else { return }
                (buckets, tags) = catalog
                catalogPending = false

                // Buckets are a spoken parameter ("start a *reading* flow"), and
                // Siri only offers the phrase once it has been handed the list.
                TimeHexShortcuts.refreshParameters()
            }

            let result = try await (flowRequest, entriesRequest)
            guard read == generation else { return }
            (flow, entries) = result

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
            guard read == generation else { return }
            loadError = error
        } catch {
            guard read == generation else { return }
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

    /// Multiple additions must commit together, just like a mixed selection.
    /// `observed`: the flow the selection was made for; another one is refused.
    func setFlowTags(_ tagIds: [Int], observed: CurrentFlow? = nil) async {
        if let observed, !flow.isRunning || observed.id != flow.id {
            actionError = "The timer changed on another device, so its tags weren't changed."
            return
        }
        guard flow.isRunning else { return }

        let current = Set((observed ?? flow).tags)
        let desired = Set(tagIds)
        guard current != desired else { return }

        let expectedFlowId = flow.id

        await run(fallback: "Couldn't update the flow's tags.") {
            // The picker can stay open across edits on another device. Check
            // every selection, including a single addition and clearing all tags.
            let latest = try await self.client.currentFlow()
            guard let expectedFlowId, latest.isRunning, latest.id == expectedFlowId,
                  let bucketId = latest.timeBucketId, Set(latest.tags) == current else {
                return ActionOutcome(success: false, message: "The timer or its tags changed. Check the timer and try again.")
            }

            if desired.isEmpty {
                return try await self.client.clearFlowTags().outcome
            }

            if desired.isSuperset(of: current), desired.count == current.count + 1,
               let added = desired.subtracting(current).first {
                return try await self.client.addTagToFlow(tagId: added).outcome
            }

            // Replace also writes the bucket and description. Preserve remote edits.
            return try await self.client.replaceFlow(
                bucketId: bucketId,
                description: latest.description,
                tagIds: tagIds,
                expectedFlowId: expectedFlowId
            ).outcome
        }
    }

    // MARK: - Entry actions

    /// Adds a completed entry by hand.
    func createEntry(_ draft: EntryDraft) async -> ActionOutcome {
        guard let bucketId = draft.bucketId, draft.isValid else {
            return ActionOutcome(success: false, message: draft.intervalProblem() ?? "Choose a bucket.")
        }

        let created = await perform(fallback: "Couldn't create the entry.") {
            try await self.client.createEntry(
                bucketId: bucketId,
                start: draft.start,
                end: draft.end,
                description: draft.description,
                tagIds: draft.tagIds
            ).outcome
        }

        if created.isUnconfirmed {
            // Refresh for users who close the editor to check before retrying.
            await refresh()
            return .unconfirmedCreate
        }
        if created.success {
            recents.record(bucketId)
        }
        return created
    }

    /// Saves `draft` over `entry`, the entry as it was when the editor opened.
    ///
    /// Only the fields the user changed are sent, each with the value `entry`
    /// held, so the server keeps every other field as stored and refuses the
    /// edit if one of these was changed on another device meanwhile (#316).
    /// That refusal comes back like any other: the editor shows its message
    /// and the entries are re-read, so the list shows the entry as it is now.
    func updateEntry(_ entry: Entry, to draft: EntryDraft) async -> ActionOutcome {
        guard draft.bucketId != nil, draft.isValid else {
            return ActionOutcome(success: false, message: draft.intervalProblem() ?? "Choose a bucket.")
        }

        let edit = draft.edit(from: entry)
        guard !edit.isEmpty else { return ActionOutcome(success: true, message: "") }

        return await perform(fallback: "Couldn't save the entry.") {
            try await self.client.editEntry(id: entry.id, edit).outcome
        }
    }

    func deleteEntry(id: Int) async -> ActionOutcome {
        await perform(fallback: "Couldn't delete the entry.") {
            try await self.client.deleteEntry(id: id).outcome
        }
    }

    /// Replaces an entry with two entries meeting at `splitPoint`.
    func splitEntry(id: Int, at splitPoint: Date) async {
        await run(fallback: "Couldn't split the entry.") {
            try await self.client.splitEntry(id: id, at: splitPoint).outcome
        }
    }
}

private extension TrackingStore {
    /// Runs a mutation and normalizes every way it can go wrong.
    ///
    /// `ActionResult.Message` is developer-facing on most endpoints, but it is
    /// the only validation detail the API returns, so it is preferred over the
    /// generic fallback when the server bothered to send one.
    @discardableResult
    func run(fallback: String, _ action: @escaping () async throws -> ActionOutcome) async -> Bool {
        let result = await perform(fallback: fallback, action)
        if !result.success {
            actionError = result.message
        }
        return result.success
    }

    /// The entry editor presents failures inline, independently of the Track alert.
    func perform(fallback: String, _ action: () async throws -> ActionOutcome) async -> ActionOutcome {
        guard connectivity.isOnline else {
            return ActionOutcome(success: false, message: "You're offline. TimeHex can't save changes until you're back online.")
        }

        isMutating = true
        defer { isMutating = false }

        do {
            let outcome = try await action()
            guard outcome.success else {
                // A refusal is often the server knowing better: the timer was
                // stopped or switched on the web, and splitting or stopping it
                // here is refused. Re-read, so the screen stops showing it.
                await refresh()
                return ActionOutcome(success: false, message: outcome.message.isEmpty ? fallback : outcome.message)
            }
        } catch {
            return .failure(error, fallback: fallback)
        }

        changeCount += 1
        // Re-read rather than patching local state: several of these endpoints
        // change more than they were asked to (starting a flow also creates an
        // entry), and the server is the only thing that knows the result.
        await refresh()
        return ActionOutcome(success: true, message: "")
    }
}
