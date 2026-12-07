//
//  EntryOwnershipDecodingTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// The Entry Day Ownership fields: the stored times for editing, the owned
/// part for what a day shows and totals, and the fallback for older servers.
@Suite("Entry Day Ownership decoding")
struct EntryOwnershipDecodingTests {
    private let decoder = JSONDecoder()

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try decoder.decode(type, from: Fixtures.data(json))
    }

    @Test("entries carry the owned part separately, falling back to the stored times")
    func entryOwnedTimes() throws {
        let split = try decode([Entry].self, Fixtures.splitDayEntries)[0]

        // An edit or split works from the stored entry, 23:00–01:00.
        #expect(split.startTime == 1_770_001_200)
        #expect(split.duration == 7200)
        // The day's list shows and totals the hour inside it.
        #expect(split.ownedStartTime == 1_770_004_800)
        #expect(split.ownedDuration == 3600)

        // An older server sends no owned fields: the stored times stand in.
        let legacy = try decode([Entry].self, Fixtures.todayEntries)[0]
        #expect(legacy.ownedStartTime == legacy.startTime)
        #expect(legacy.ownedDuration == legacy.duration)
    }

    @Test("composite/day totals the owned part, so a split entry is not counted in full on both days")
    func dayCompositeOwnedTimes() throws {
        let composite = try decode(DayComposite.self, Fixtures.splitDayComposite)

        #expect(composite.entries[0].startTime == 1_770_001_200)
        #expect(composite.trackedTotal == 3600)
        #expect(composite.bucketTotals.first?.duration == 3600)

        // An older server sends no owned fields: the stored times stand in.
        #expect(try decode(DayComposite.self, Fixtures.dayComposite).entries[0].duration == 7200)
    }
}
