//
//  TagManagementStore.swift
//  TimeHex
//

import Foundation
import Observation

/// The tag lifecycle: create, rename, delete.
///
/// Shorter than the bucket story because tags have no soft-delete — deleting
/// one detaches it from every entry and flow and it is gone.
@MainActor
@Observable
final class TagManagementStore: CatalogMutating {
    private(set) var tags: [Tag] = []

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

    var canEdit: Bool {
        !isOffline && !isMutating
    }

    func load() async {
        do {
            tags = try await client.tags()
            loadError = nil
            hasLoaded = true
        } catch is CancellationError {
            // Cancelled by the view (navigation, a released pull-to-refresh),
            // not failed: no error banner for it.
        } catch let error as APIError {
            loadError = error
        } catch {
            loadError = .transport(code: .unknown)
        }
    }

    @discardableResult
    func create(name: String, code: String, colorHex: String) async -> Bool {
        await perform(fallback: "Couldn't create the tag.") {
            try await self.client.createTag(name: name, code: code, color: colorHex).outcome
        }
    }

    /// Saves the editor's fields over `tag`, the tag as it was when the editor
    /// opened, sending only the fields that differ; see
    /// `BucketManagementStore.update`.
    @discardableResult
    func update(_ tag: Tag, name: String, code: String, colorHex: String) async -> Bool {
        let changes = CatalogFieldChanges(
            name: name,
            code: code,
            color: colorHex,
            opened: tag
        )
        guard !changes.isEmpty else { return true }
        return await perform(fallback: "Couldn't save the tag.") {
            try await self.client.editTag(
                id: tag.id,
                name: changes.name,
                code: changes.code,
                color: changes.color
            ).outcome
        }
    }

    /// Permanent — there is no tag equivalent of a soft-deleted bucket.
    @discardableResult
    func delete(id: Int) async -> Bool {
        await perform(fallback: "Couldn't delete the tag.") {
            try await self.client.deleteTag(id: id).outcome
        }
    }
}
