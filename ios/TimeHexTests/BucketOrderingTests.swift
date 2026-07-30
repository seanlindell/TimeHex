//
//  BucketOrderingTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #76 acceptance: the picker leads with the buckets a user actually reaches for.
@Suite("Bucket ordering")
struct BucketOrderingTests {
    private func bucket(_ id: Int, _ name: String) -> Bucket {
        Bucket(id: id, name: name, code: name.prefix(2).uppercased(), color: "#22c55e", userId: 7, deleted: false)
    }

    private var buckets: [Bucket] {
        [bucket(1, "Deep Work"), bucket(2, "admin"), bucket(3, "Meetings"), bucket(4, "Break")]
    }

    @Test("recents lead, in recency order")
    func recentsFirst() {
        let ordered = BucketOrdering.order(buckets, recentIds: [3, 1])

        #expect(ordered.map(\.id).prefix(2) == [3, 1])
    }

    @Test("the rest follow alphabetically, ignoring case")
    func remainderSortedByName() {
        let ordered = BucketOrdering.order(buckets, recentIds: [3])

        // "admin" must not sort after every capitalized name.
        #expect(ordered.map(\.name) == ["Meetings", "admin", "Break", "Deep Work"])
    }

    @Test("with no recents everything is alphabetical")
    func noRecents() {
        let ordered = BucketOrdering.order(buckets, recentIds: [])

        #expect(ordered.map(\.name) == ["admin", "Break", "Deep Work", "Meetings"])
    }

    @Test("a recent id for a bucket that no longer exists is skipped")
    func staleRecentId() {
        // Reachable in practice: a bucket deleted on the web keeps its id in
        // this device's list.
        let ordered = BucketOrdering.order(buckets, recentIds: [99, 2])

        #expect(ordered.count == buckets.count)
        #expect(ordered.first?.id == 2)
    }

    @Test("a bucket is never listed twice")
    func noDuplicates() {
        let ordered = BucketOrdering.order(buckets, recentIds: [1, 1, 2])

        #expect(ordered.count == buckets.count)
        #expect(Set(ordered.map(\.id)).count == buckets.count)
    }
}

@Suite("Bucket recents")
struct BucketRecentsTests {
    /// A throwaway suite per test, since these tests run in parallel and all
    /// write the same key.
    private func makeDefaults() -> UserDefaults {
        let name = "timehex.tests.\(UUID().uuidString)"
        UserDefaults().removePersistentDomain(forName: name)
        return UserDefaults(suiteName: name)!
    }

    @Test("the most recently used bucket comes first")
    func recordMovesToFront() {
        let recents = BucketRecents(defaults: makeDefaults())

        recents.record(1)
        recents.record(2)
        recents.record(1)

        #expect(recents.ids == [1, 2])
    }

    @Test("the list is capped")
    func capped() {
        let recents = BucketRecents(defaults: makeDefaults())

        for id in 1 ... (BucketRecents.limit + 5) {
            recents.record(id)
        }

        #expect(recents.ids.count == BucketRecents.limit)
        // Newest kept, oldest dropped.
        #expect(recents.ids.first == BucketRecents.limit + 5)
        #expect(!recents.ids.contains(1))
    }

    @Test("seeding fills an empty list and dedupes")
    func seedsWhenEmpty() {
        let recents = BucketRecents(defaults: makeDefaults())

        recents.seedIfEmpty(with: [3, 1, 3, 2])

        #expect(recents.ids == [3, 1, 2])
    }

    @Test("seeding never overwrites what this device has learned")
    func seedIsNotDestructive() {
        let recents = BucketRecents(defaults: makeDefaults())
        recents.record(9)

        recents.seedIfEmpty(with: [1, 2, 3])

        #expect(recents.ids == [9])
    }

    @Test("signing out clears the list")
    func clears() {
        let recents = BucketRecents(defaults: makeDefaults())
        recents.record(1)

        recents.clear()

        #expect(recents.ids.isEmpty)
    }
}
