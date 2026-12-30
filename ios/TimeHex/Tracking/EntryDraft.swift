//
//  EntryDraft.swift
//  TimeHex
//

import Foundation

/// The editable shape of a time entry, shared by the add and edit forms.
///
/// `bucketId` is optional only because a brand-new entry starts without one;
/// `isValid` refuses to let that reach the server, along with the zero- or
/// negative-length range `entry/create` rejects.
nonisolated struct EntryDraft: Equatable {
    var bucketId: Int?
    var start: Date
    var end: Date
    var description: String
    var tagIds: [Int]
    private var original: Entry?
    /// Baseline tags for optimistic conflict checks; pruned alongside `tagIds`
    /// when a tag is deleted from the catalog while the editor is open.
    private var expectedTagIds: [Int]?

    init(bucketId: Int? = nil, start: Date, end: Date, description: String = "", tagIds: [Int] = []) {
        self.bucketId = bucketId
        self.start = start
        self.end = end
        self.description = description
        self.tagIds = tagIds
    }

    var duration: TimeInterval {
        end.timeIntervalSince(start)
    }

    var isValid: Bool {
        bucketId != nil && intervalProblem() == nil
    }

    /// Mirror shared/utils/entryBounds.ts using the whole seconds sent by APIClient.
    /// Unchanged legacy times are editable, and a long timer may be shortened.
    func intervalProblem(now: Date = Date()) -> String? {
        let startSeconds = Epoch.seconds(from: start)
        let endSeconds = Epoch.seconds(from: end)
        guard startSeconds < endSeconds else { return "An entry has to end after it starts." }
        if let original, start == original.startDate, end == original.endDate {
            return nil
        }
        guard startSeconds >= 946_684_800 else { return "Entries cannot start before the year 2000." }
        let day = 24 * 60 * 60
        guard endSeconds <= Epoch.seconds(from: now) + 7 * day else {
            return "Entries cannot end more than 7 days from now."
        }
        let originalLength = Int(original?.duration ?? 0)
        if endSeconds - startSeconds > max(31 * day, originalLength) {
            return originalLength > 31 * day
                ? "An entry longer than 31 days can only be kept the same length or shortened."
                : "An entry cannot be longer than 31 days."
        }
        return nil
    }

    /// Defaults for "add entry" from the today view: it ends now, and starts
    /// where the last entry left off — the common case is filling in the gap
    /// you forgot to track.
    ///
    /// `previousEnd` is ignored when it isn't actually in the past, which is
    /// what a still-running flow or a clock skew would produce.
    static func newEntry(previousEnd: Date?, now: Date = Date()) -> EntryDraft {
        let fallbackStart = now.addingTimeInterval(-defaultLength)
        let start = previousEnd.map { $0 < now ? $0 : fallbackStart } ?? fallbackStart

        return EntryDraft(start: start, end: now)
    }

    /// Loads an existing entry into the form.
    init(entry: Entry) {
        let initialTagIds = entry.tags.map(\.id)
        self.init(
            bucketId: entry.timeBucketId,
            start: entry.startDate,
            end: entry.endDate,
            description: entry.description ?? "",
            tagIds: initialTagIds
        )
        original = entry
        expectedTagIds = initialTagIds
    }

    /// Drops tag ids removed from the account's catalog from both the draft and
    /// its conflict baseline once a fresh catalog has loaded (`catalogVersion > 0`).
    /// Never prunes while `catalogVersion == 0` (catalog still loading).
    mutating func pruneDeletedTags(available tags: [Tag], catalogVersion: Int) {
        guard catalogVersion > 0 else { return }
        let validIds = Set(tags.map(\.id))
        let prunedDraft = tagIds.filter { validIds.contains($0) }
        let prunedExpected = expectedTagIds?.filter { validIds.contains($0) }
        if prunedDraft != tagIds {
            tagIds = prunedDraft
        }
        if prunedExpected != expectedTagIds {
            expectedTagIds = prunedExpected
        }
    }

    /// What saving this draft over `entry` changes, with what `entry` held for
    /// each changed field (#316). `entry` must be the entry as it was when the
    /// form opened, not as it is now, or the server cannot tell that another
    /// device changed it in between.
    ///
    /// The editor trims the description before it gets here, but a stored one
    /// may carry spaces (the web doesn't trim), so it is compared trimmed: an
    /// untouched description stays out of the request. When it is sent, the
    /// expected value is the stored one, untrimmed, which is what the server
    /// compares against.
    func edit(from entry: Entry) -> EntryEdit {
        let opened = EntryDraft(entry: entry)
        var edit = EntryEdit()

        let start = Epoch.seconds(from: start)
        let end = Epoch.seconds(from: end)
        let openedStart = Epoch.seconds(from: opened.start)
        let openedEnd = Epoch.seconds(from: opened.end)
        if start != openedStart || end != openedEnd {
            edit.startTime = .init(value: start, expected: openedStart)
            edit.endTime = .init(value: end, expected: openedEnd)
        }

        if let bucketId, bucketId != opened.bucketId {
            edit.bucketId = .init(value: bucketId, expected: opened.bucketId)
        }

        if description != opened.description.trimmingCharacters(in: .whitespacesAndNewlines) {
            // `expectedDescription: ""` matches an entry with no description.
            edit.description = .init(value: description, expected: opened.description)
        }

        let expectedTags = expectedTagIds ?? opened.tagIds
        if Set(tagIds) != Set(expectedTags) {
            edit.tagIds = .init(value: tagIds, expected: expectedTags)
        }

        return edit
    }

    /// How long a manually added entry is assumed to be when there's nothing
    /// earlier today to anchor its start to.
    private static let defaultLength: TimeInterval = 3600
}
