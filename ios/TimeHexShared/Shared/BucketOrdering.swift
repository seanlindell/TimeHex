//
//  BucketOrdering.swift
//  TimeHex
//

import Foundation

/// Which buckets this device started a flow in most recently, most recent first.
///
/// Device-local rather than server-side on purpose: there is no "recents"
/// endpoint, and deriving the order from `entry/today` alone would leave the
/// picker unordered every morning. Storing ids (not buckets) keeps the list
/// valid when a bucket is renamed or recolored on the web; ids that no longer
/// resolve are simply skipped when the order is applied.
///
/// Stored in the App Group rather than `UserDefaults.standard` so the widget's
/// quick-start buttons offer the same buckets, in the same order, as the
/// in-app picker. A device upgrading from an earlier build starts with an empty
/// list and re-seeds itself from today's entries on the next load.
nonisolated struct BucketRecents {
    /// Enough to fill the top row or two of the picker without the list turning
    /// into "every bucket, in a surprising order".
    static let limit = 8

    private static let key = "timehex.recentBuckets"

    private let defaults: UserDefaults

    init(defaults: UserDefaults = AppGroup.defaults) {
        self.defaults = defaults
    }

    var ids: [Int] {
        (defaults.array(forKey: Self.key) as? [Int]) ?? []
    }

    /// Moves `bucketId` to the front, dropping the oldest beyond `limit`.
    func record(_ bucketId: Int) {
        var updated = ids.filter { $0 != bucketId }
        updated.insert(bucketId, at: 0)
        defaults.set(Array(updated.prefix(Self.limit)), forKey: Self.key)
    }

    /// Fills the list from today's activity the first time the app runs, so a
    /// user who has been tracking on the web doesn't get an unordered picker.
    /// Does nothing once anything has been recorded on this device.
    func seedIfEmpty(with bucketIds: [Int]) {
        guard ids.isEmpty, !bucketIds.isEmpty else { return }

        var seen: [Int] = []
        for bucketId in bucketIds where !seen.contains(bucketId) {
            seen.append(bucketId)
        }
        defaults.set(Array(seen.prefix(Self.limit)), forKey: Self.key)
    }

    func clear() {
        defaults.removeObject(forKey: Self.key)
    }
}

/// Puts the buckets a user actually reaches for at the top of the picker.
nonisolated enum BucketOrdering {
    /// Recently used first in `recentIds` order, then everything else by name.
    ///
    /// The tail is sorted case- and diacritic-insensitively so "email" and
    /// "Email" don't land in different halves of the list.
    static func order(_ buckets: [Bucket], recentIds: [Int]) -> [Bucket] {
        let byId = Dictionary(buckets.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })

        // Skips ids for buckets that were deleted or belong to another account,
        // and drops a repeated id rather than listing its bucket twice —
        // `ForEach` over duplicate ids misbehaves.
        var recentIdSet: Set<Int> = []
        let recent = recentIds.compactMap { id -> Bucket? in
            guard let bucket = byId[id], recentIdSet.insert(id).inserted else { return nil }
            return bucket
        }

        let rest = buckets
            .filter { !recentIdSet.contains($0.id) }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }

        return recent + rest
    }
}
