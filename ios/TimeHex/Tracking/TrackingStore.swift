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

    let client: APIClient
    private let connectivity: any ConnectivityReporting
    let recents: BucketRecents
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

    /// The view's clock ticks once a minute, so just after midnight it can
    /// still read yesterday while `entries` are already the new day's.
    func clamped(_ now: Date) -> Date {
        max(now, displayedDay ?? now)
    }

    /// Everything tracked today, including what today owns of the running flow
    /// so far. The entries arrive already cut to that.
    func trackedToday(
        asOf now: Date = Date(),
        boundary: DayBoundary,
        fillType: UserSettings.EntryFillType
    ) -> TimeInterval {
        let now = clamped(now)
        return entries.reduce(0) { $0 + $1.ownedDuration }
            + flow.ownedElapsed(asOf: now, dayStart: boundary.startOfDay(for: now), fillType: fillType)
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
    private var activeCatalogLoads = 0
    /// Bumped each time a fresh catalog (`buckets` and `tags`) commits from the
    /// server, so open drafts can prune deleted tags without wiping selections
    /// while the catalog is still loading or stale.
    private(set) var catalogVersion = 0
    private(set) var changeCount = 0
    private var generation = 0

    /// True until a load has read the buckets and tags since one last asked for
    /// them: a load that failed or was cancelled leaves it true.
    var catalogStale: Bool {
        !hasLoaded || catalogPending
    }

    func refresh() async {
        await load(includingCatalog: catalogStale)
    }

    /// Loads the catalog when a picker opens after an earlier load failed or
    /// was cancelled before buckets and tags arrived. Does nothing while a
    /// catalog load is already in flight (a sheet doesn't cancel Track's load).
    func ensureCatalogLoaded() async {
        guard catalogStale, activeCatalogLoads == 0, connectivity.isOnline else { return }
        await load()
    }

    private func fetchCatalog() async throws -> ([Bucket], [Tag]) {
        async let bucketsRequest = client.buckets()
        async let tagsRequest = client.tags()
        return try await (bucketsRequest, tagsRequest)
    }

    private func load(includingCatalog: Bool) async {
        generation += 1
        let read = generation
        if includingCatalog {
            catalogPending = true
            activeCatalogLoads += 1
        }
        defer {
            if includingCatalog {
                activeCatalogLoads -= 1
            }
        }
        let claim = snapshotStore.claim() // before the reads; see `TrackingSnapshotStore`
        do {
            try await runLoad(includingCatalog: includingCatalog, read: read, claim: claim)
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

    private func runLoad(
        includingCatalog: Bool,
        read: Int,
        claim: TrackingSnapshotStore.Claim
    ) async throws {
        async let flowRequest = fetchFlowResult()
        async let entriesRequest = client.todayEntries()
        async let catalogRequest: ([Bucket], [Tag])? = includingCatalog ? try await fetchCatalog() : nil

        // The flow is shown, and handed to the Live Activity and widgets, as soon
        // as it answers: a slow or failed catalog or entries read mustn't hold up
        // a stopped or switched timer.
        let flowResult = try await flowRequest
        guard read == generation else { return }
        if case let .success(loadedFlow) = flowResult {
            flow = loadedFlow
            await TrackingSync.publish(flow: TrackingSnapshot.Flow(loadedFlow), store: snapshotStore, claim: claim)
        }

        if let catalog = try await catalogRequest {
            guard read == generation else { return }
            applyCatalog(catalog)
        }

        // A failed flow read still lets the catalog land, so pickers have it; then fail.
        _ = try flowResult.get()

        let loadedEntries = try await entriesRequest
        guard read == generation else { return }
        applyEntries(loadedEntries, claim: claim)
    }

    private func fetchFlowResult() async throws -> Result<CurrentFlow, any Error> {
        do {
            return try await .success(client.currentFlow())
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            return .failure(error)
        }
    }

    private func applyCatalog(_ catalog: ([Bucket], [Tag])) {
        (buckets, tags) = catalog
        catalogPending = false
        catalogVersion += 1
        // Buckets are a spoken parameter ("start a *reading* flow"), and
        // Siri only offers the phrase once it has been handed the list.
        TimeHexShortcuts.refreshParameters()
    }

    private func applyEntries(_ loadedEntries: [Entry], claim: TrackingSnapshotStore.Claim) {
        entries = loadedEntries
        // Seeded from today rather than left empty so a user who tracks on
        // the web still gets a sensibly ordered picker on first launch.
        recents.seedIfEmpty(with: entries.reversed().compactMap(\.timeBucketId))
        loadError = nil
        hasLoaded = true
        // The flow went out as soon as it arrived; publish only quick-start
        // buckets here so a Stop made during the load isn't overwritten.
        TrackingSync.publish(quickStartBuckets: orderedBuckets, store: snapshotStore, claim: claim)
    }

    // MARK: - Flow actions

    /// Closes whatever flow is running into an entry, even one started on
    /// another device since the screen last refreshed.
    func stopFlow() async {
        let claim = snapshotStore.claim()
        await run(fallback: "Couldn't stop the timer.") {
            let outcome = try await self.client.stopFlow().outcome
            if outcome.success {
                // A confirmed stop takes the timer down now, so a refresh that
                // fails can't leave it counting.
                self.generation += 1
                self.flow = .idle
                await TrackingSync.publish(flow: nil, store: self.snapshotStore, claim: claim)
            }
            return outcome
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
}

extension TrackingStore {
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
