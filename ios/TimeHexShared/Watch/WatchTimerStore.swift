//
//  WatchTimerStore.swift
//  TimeHex
//

import Foundation
import Observation

/// The watch's timer screen: what is running, and the buckets to start or
/// switch to.
///
/// A small sibling of the iPhone's `TrackingStore`, with the same two rules: a
/// failed read keeps the last good one on screen, and every change is followed
/// by a fresh read, since the server is what knows the result.
@MainActor
@Observable
final class WatchTimerStore {
    private(set) var flow: CurrentFlow = .idle
    private(set) var buckets: [Bucket] = []
    /// False until the timer and the buckets have been read once.
    private(set) var hasLoaded = false
    private(set) var isMutating = false
    /// Why the last read failed. Cleared by the next one that works.
    private(set) var loadError: APIError?
    /// Counts the changes made here, for whatever else shows the day.
    private(set) var changeCount = 0
    /// Why the watch app and the server don't fit; nil while they do, or while
    /// nobody could say.
    private(set) var versionMismatch: VersionMismatch?
    /// Shown as an alert, whose dismissal clears it.
    var actionError: String?

    @ObservationIgnored private let client: APIClient
    @ObservationIgnored private let recents: BucketRecents
    @ObservationIgnored private let onFlowChanged: () -> Void
    @ObservationIgnored private var generation = 0

    /// - Parameter onFlowChanged: called after each change that went through.
    init(client: APIClient, recents: BucketRecents = BucketRecents(), onFlowChanged: @escaping () -> Void = {}) {
        self.client = client
        self.recents = recents
        self.onFlowChanged = onFlowChanged
    }

    var serverName: String {
        client.environment.displayName
    }

    /// The buckets a tap can start: recently used first, without the one that
    /// is already running.
    var choices: [Bucket] {
        BucketOrdering.order(buckets, recentIds: recents.ids)
            .filter { !flow.isRunning || $0.id != flow.timeBucketId }
    }

    func refresh() async {
        generation += 1
        let read = generation
        async let versionRequest = try? client.serverVersion()
        do {
            async let flowRequest = client.currentFlow()
            async let bucketsRequest = client.buckets()

            // On its own, as soon as it answers: it is what the wrist was
            // raised for.
            let loadedFlow = try await flowRequest
            guard read == generation else { return }
            flow = loadedFlow

            let loadedBuckets = try await bucketsRequest
            guard read == generation else { return }
            buckets = loadedBuckets
            await seedRecents()
            guard read == generation else { return }
            loadError = nil
            hasLoaded = true
        } catch is CancellationError {
            // The app went to the background; the next read is on its way.
        } catch {
            guard read == generation else { return }
            loadError = error as? APIError ?? .transport(code: .unknown)
        }
        // A failed check neither blocks the app nor lifts a mismatch.
        if let version = await versionRequest, read == generation {
            versionMismatch = version.mismatch
        }
    }

    /// A new watch hasn't started anything yet, so its list begins with what
    /// was tracked today, wherever that was.
    private func seedRecents() async {
        guard recents.ids.isEmpty, let entries = try? await client.todayEntries() else { return }
        recents.seedIfEmpty(with: entries.reversed().compactMap(\.timeBucketId))
    }

    /// Starts tracking in `bucket`. A running timer is saved as an entry
    /// first, so this is also "switch".
    func start(_ bucket: Bucket) async {
        await run(fallback: "Couldn't start the timer.") {
            let result = try await self.client.startFlow(bucketId: bucket.id)
            if result.success {
                self.recents.record(bucket.id)
            }
            return result
        }
    }

    /// Saves whatever is running as an entry, as the iPhone's Stop does.
    func stop() async {
        await run(fallback: "Couldn't stop the timer.") {
            let result = try await self.client.stopFlow()
            if result.success {
                // Now, so a read that fails afterwards can't leave it counting.
                self.flow = .idle
            }
            return result
        }
    }

    private func run(fallback: String, _ action: () async throws -> ActionResult<NoResponseObject>) async {
        guard !isMutating else { return }
        isMutating = true
        defer { isMutating = false }
        // A read under way may have been answered before this change.
        generation += 1

        do {
            let result = try await action()
            if result.success {
                changeCount += 1
                onFlowChanged()
            } else {
                actionError = result.message.isEmpty ? fallback : result.message
            }
        } catch {
            actionError = (error as? APIError)?.userMessage ?? fallback
        }
        // After a refusal or a lost answer too: the timer on screen may not be
        // the one the server has.
        await refresh()
    }
}
