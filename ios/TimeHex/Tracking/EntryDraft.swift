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

    /// Mirrors the server's own checks (`EntryService.createEntry` requires
    /// `startTime < endTime` and a bucket the account owns), so the Save button
    /// can stay disabled instead of round-tripping to "Could not create entry".
    var isValid: Bool {
        bucketId != nil && start < end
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
        self.init(
            bucketId: entry.timeBucketId,
            start: entry.startDate,
            end: entry.endDate,
            description: entry.description ?? "",
            tagIds: entry.tags.map(\.id)
        )
    }

    /// How long a manually added entry is assumed to be when there's nothing
    /// earlier today to anchor its start to.
    private static let defaultLength: TimeInterval = 3600
}
