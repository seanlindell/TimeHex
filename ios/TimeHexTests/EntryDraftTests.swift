//
//  EntryDraftTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #78 acceptance: the add-entry form defaults sensibly and refuses what the
/// server would reject anyway.
@Suite("Entry draft")
struct EntryDraftTests {
    private let now = Date(timeIntervalSince1970: 1_770_000_000)

    @Test("a new entry ends now and starts where the last one left off")
    func startsAtPreviousEnd() {
        let previousEnd = now.addingTimeInterval(-1800)

        let draft = EntryDraft.newEntry(previousEnd: previousEnd, now: now)

        #expect(draft.start == previousEnd)
        #expect(draft.end == now)
        #expect(draft.duration == 1800)
    }

    @Test("an empty day falls back to a one-hour block")
    func fallsBackWithoutAPreviousEntry() {
        let draft = EntryDraft.newEntry(previousEnd: nil, now: now)

        #expect(draft.duration == 3600)
        #expect(draft.end == now)
    }

    @Test("a previous end that isn't in the past is ignored")
    func ignoresNonPastPreviousEnd() {
        // What a running flow or a skewed clock produces; using it verbatim
        // would open the form on a zero- or negative-length entry.
        let draft = EntryDraft.newEntry(previousEnd: now.addingTimeInterval(60), now: now)

        #expect(draft.duration == 3600)
    }

    @Test("a draft without a bucket can't be saved")
    func requiresABucket() {
        let draft = EntryDraft.newEntry(previousEnd: nil, now: now)

        #expect(draft.isValid == false)
    }

    @Test("an entry has to end after it starts", arguments: [0.0, -60.0])
    func rejectsNonPositiveDuration(offset: Double) {
        var draft = EntryDraft.newEntry(previousEnd: nil, now: now)
        draft.bucketId = 1
        draft.end = draft.start.addingTimeInterval(offset)

        #expect(draft.isValid == false)
    }

    @Test("a bucket and an in-bounds range allow saving")
    func acceptsAValidDraft() {
        var draft = EntryDraft.newEntry(previousEnd: nil, now: now)
        draft.bucketId = 1

        #expect(draft.isValid)
    }

    @Test("Entry limits include the boundary and check the seconds sent on the wire")
    func intervalLimits() {
        let day: TimeInterval = 86400
        let earliest = Date(timeIntervalSince1970: 946_684_800)
        var draft = EntryDraft(bucketId: 1, start: earliest, end: earliest.addingTimeInterval(31 * day))
        #expect(draft.isValid)
        draft.end.addTimeInterval(1)
        #expect(!draft.isValid)
        #expect(draft.intervalProblem()?.contains("31 days") == true)
        draft.end = earliest.addingTimeInterval(0.5)
        #expect(!draft.isValid)
        draft.start.addTimeInterval(-1)
        #expect(!draft.isValid)
        #expect(draft.intervalProblem()?.contains("2000") == true)

        draft.start = now
        draft.end = now.addingTimeInterval(7 * day)
        #expect(draft.intervalProblem(now: now) == nil)
        draft.end.addTimeInterval(1)
        #expect(draft.intervalProblem(now: now)?.contains("7 days") == true)
    }

    @Test("An old entry can keep its dates and an oversized timer can shrink")
    func legacyEdits() {
        let day: TimeInterval = 86400
        let entry = Entry(
            id: 1, startTime: 946_684_799, endTime: 946_684_799 + 35 * day,
            description: nil, timeBucketId: 1, timeBucketName: nil,
            timeBucketCode: nil, timeBucketColor: nil, tags: []
        )
        var draft = EntryDraft(entry: entry)
        draft.description = "Corrected"
        #expect(draft.isValid)
        draft.start.addTimeInterval(day)
        #expect(draft.isValid)
        draft.end.addTimeInterval(day + 1)
        #expect(!draft.isValid)
    }

    @Test("editing loads every field off the entry")
    func loadsFromAnEntry() throws {
        let entries = try JSONDecoder().decode([Entry].self, from: Fixtures.data(Fixtures.todayEntries))
        let entry = try #require(entries.first)

        let draft = EntryDraft(entry: entry)

        #expect(draft.bucketId == entry.timeBucketId)
        #expect(draft.start == entry.startDate)
        #expect(draft.end == entry.endDate)
        #expect(draft.description == "Wrote the networking layer")
        #expect(draft.tagIds == [3])
    }

    @Test("an entry with no description edits as an empty field, not \"nil\"")
    func nilDescriptionBecomesEmpty() throws {
        let entries = try JSONDecoder().decode([Entry].self, from: Fixtures.data(Fixtures.todayEntries))
        let entry = try #require(entries.last)

        #expect(EntryDraft(entry: entry).description.isEmpty)
    }
}
