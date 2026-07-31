//
//  BucketEntity.swift
//  TimeHex
//

import AppIntents
import Foundation

/// A time bucket, as Siri and Shortcuts see it.
///
/// Separate from `Bucket` because the two answer to different owners: `Bucket`
/// mirrors the API's shape and changes when the API does, while this is a
/// user-visible vocabulary — the thing someone says out loud in "start a *deep
/// work* flow". Keeping them apart also keeps `AppIntents` out of the model
/// layer the widgets and the app share.
nonisolated struct BucketEntity: AppEntity, Identifiable, Hashable, Sendable {
    let id: Int
    let name: String
    let code: String

    static let typeDisplayRepresentation = TypeDisplayRepresentation(
        name: "Bucket",
        numericFormat: "\(placeholder: .int) buckets"
    )

    static let defaultQuery = BucketEntityQuery()

    var displayRepresentation: DisplayRepresentation {
        // The code is the short label the web shows on blocks; it disambiguates
        // two similarly named buckets in the Shortcuts picker.
        DisplayRepresentation(title: "\(name)", subtitle: "\(code)")
    }

    init(id: Int, name: String, code: String) {
        self.id = id
        self.name = name
        self.code = code
    }

    init(_ bucket: Bucket) {
        self.init(id: bucket.id, name: bucket.name, code: bucket.code)
    }

    init(_ bucket: TrackingSnapshot.QuickStartBucket) {
        self.init(id: bucket.id, name: bucket.name, code: bucket.code)
    }
}

/// Resolves buckets for the Shortcuts picker and for spoken parameters.
///
/// Conforms to `EntityStringQuery` as well as `EntityQuery` so Siri can match
/// what it heard ("start a *reading* flow") against bucket names without the
/// user first picking one in the Shortcuts editor.
nonisolated struct BucketEntityQuery: EntityQuery, EntityStringQuery, Sendable {
    /// Called with ids the user picked earlier. Those ids can be stale — a
    /// bucket deleted on the web is simply dropped, which makes Shortcuts show
    /// the parameter as needing to be chosen again.
    func entities(for identifiers: [Int]) async throws -> [BucketEntity] {
        let wanted = Set(identifiers)
        return try await allBuckets().filter { wanted.contains($0.id) }
    }

    func entities(matching string: String) async throws -> [BucketEntity] {
        try await allBuckets().filter {
            $0.name.localizedCaseInsensitiveContains(string) || $0.code.localizedCaseInsensitiveContains(string)
        }
    }

    /// What the picker shows before anything is typed, and what Siri offers when
    /// it needs to disambiguate: recently used buckets first, like the in-app
    /// picker.
    func suggestedEntities() async throws -> [BucketEntity] {
        try await allBuckets()
    }

    private func allBuckets() async throws -> [BucketEntity] {
        guard let client = SharedAPIClient.make() else {
            // Signed out, or the token isn't readable because the device hasn't
            // been unlocked since boot. The cache is the only vocabulary left.
            return cachedBuckets()
        }

        do {
            let buckets = try await client.buckets()
            return BucketOrdering.order(buckets, recentIds: BucketRecents().ids).map(BucketEntity.init)
        } catch {
            return cachedBuckets()
        }
    }

    private func cachedBuckets() -> [BucketEntity] {
        (TrackingSnapshotStore().load()?.quickStartBuckets ?? []).map(BucketEntity.init)
    }
}
