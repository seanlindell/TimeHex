//
//  BucketManagementStore.swift
//  TimeHex
//

import Foundation
import Observation

/// The bucket lifecycle: create, rename, soft-delete, restore, and erase.
///
/// Separate from `TrackingStore` even though both hold buckets, because they
/// hold them for different reasons — the Track tab wants the list a flow can be
/// started in, this wants both lists plus what a permanent delete would cost.
/// `CatalogRevision` is how the Track tab hears about a change made here.
@MainActor
@Observable
final class BucketManagementStore: CatalogMutating {
    /// Buckets a flow can be started in, in the server's code order — not the
    /// recents-first order the pickers use, because this is a catalog to scan
    /// rather than a list to pick from quickly.
    private(set) var active: [Bucket] = []
    /// Soft-deleted buckets: still on every entry that used them, but no longer
    /// startable. Restorable, or erasable outright.
    private(set) var deleted: [Bucket] = []
    /// Entries that a permanent delete would take with it, by bucket id, so the
    /// confirmation can name a number instead of saying "some".
    private(set) var deleteImpacts: [Int: Int] = [:]

    private(set) var hasLoaded = false
    private(set) var loadError: APIError?

    // Settable because `CatalogMutating.perform` writes them.
    var isMutating = false
    var actionError: String?

    let catalog: CatalogRevision
    let connectivity: any ConnectivityReporting

    private let client: APIClient

    init(client: APIClient, connectivity: any ConnectivityReporting, catalog: CatalogRevision) {
        self.client = client
        self.connectivity = connectivity
        self.catalog = catalog
    }

    var isOffline: Bool {
        !connectivity.isOnline || loadError?.isOffline == true
    }

    /// Whether writes are allowed right now. There is no offline write queue
    /// (Phase 8), so a change made offline is refused rather than dropped.
    var canEdit: Bool {
        !isOffline && !isMutating
    }

    // MARK: - Loading

    /// Both lists, plus the delete impact of every deleted bucket.
    ///
    /// The impacts are fetched up front rather than on demand: they are one
    /// small request each and only for buckets already deleted, and a
    /// confirmation dialog is the wrong place to start a network call.
    func load() async {
        do {
            async let activeRequest = client.buckets()
            async let deletedRequest = client.deletedBuckets()
            (active, deleted) = try await (activeRequest, deletedRequest)

            deleteImpacts = await impacts(for: deleted)

            loadError = nil
            hasLoaded = true
        } catch is CancellationError {
            // Cancelled by the view (navigation, a released pull-to-refresh),
            // not failed: no error banner for it.
        } catch let error as APIError {
            // Keeps the last good lists on screen, like every other store.
            loadError = error
        } catch {
            loadError = .transport(code: .unknown)
        }
    }

    private func impacts(for buckets: [Bucket]) async -> [Int: Int] {
        await withTaskGroup(of: (Int, Int?).self) { group in
            for bucket in buckets {
                group.addTask { [client] in
                    await (bucket.id, try? client.bucketDeleteImpact(id: bucket.id)?.entryCount)
                }
            }

            var impacts: [Int: Int] = [:]
            for await (bucketId, count) in group {
                impacts[bucketId] = count
            }
            return impacts
        }
    }

    // MARK: - Actions

    @discardableResult
    func create(name: String, code: String, colorHex: String) async -> Bool {
        await perform(fallback: "Couldn't create the bucket.") {
            try await self.client.createBucket(name: name, code: code, color: colorHex).outcome
        }
    }

    /// Saves a bucket. Every field is written as sent, so the form has to pass
    /// back the ones it didn't change.
    @discardableResult
    func update(id: Int, name: String, code: String, colorHex: String) async -> Bool {
        await perform(fallback: "Couldn't save the bucket.") {
            try await self.client.editBucket(id: id, name: name, code: code, color: colorHex).outcome
        }
    }

    /// Soft delete: entries keep the bucket, but no new flow can use it.
    @discardableResult
    func delete(id: Int) async -> Bool {
        await perform(fallback: "Couldn't delete the bucket.") {
            try await self.client.deleteBucket(id: id).outcome
        }
    }

    @discardableResult
    func restore(id: Int) async -> Bool {
        await perform(fallback: "Couldn't restore the bucket.") {
            try await self.client.restoreBucket(id: id).outcome
        }
    }

    /// Erases a soft-deleted bucket and every entry logged against it.
    @discardableResult
    func permanentlyDelete(id: Int) async -> Bool {
        await perform(fallback: "Couldn't permanently delete the bucket.") {
            try await self.client.permanentlyDeleteBucket(id: id).outcome
        }
    }
}
