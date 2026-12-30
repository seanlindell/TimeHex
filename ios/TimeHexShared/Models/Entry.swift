//
//  Entry.swift
//  TimeHex
//

import Foundation

/// A logged time block joined with its bucket columns.
///
/// Mirrors `shared/types/view/EntryView.ts` (`GET /api/entry/today`,
/// `GET /api/entry/[id]`).
///
/// The bucket columns are nullable because the join is a left join — an entry
/// whose bucket was hard-deleted keeps its times but loses its bucket detail.
nonisolated struct Entry: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    /// Epoch **seconds**. `Double` rather than `Int` on purpose — see `endTime`.
    let startTime: Double
    /// Epoch **seconds**. `Double` is defensive: the entry endpoints return whole-second
    /// database columns (they no longer append the running flow with a fractional
    /// `DateTime.now().toSeconds()` end time), but other endpoints still compute seconds
    /// with Luxon, and decoding a fractional value into `Int` throws.
    let endTime: Double
    /// Epoch seconds. The part of the entry the requested day counts under the
    /// account's Entry Day Ownership setting — clamped to the day under
    /// `split_time`. Servers before that setting applied everywhere don't send
    /// it (their `/api/entry/today` clamped `StartTime`/`EndTime` instead), so
    /// it falls back to the stored time. Display and day totals only: an edit
    /// or a split always works from `startTime`/`endTime`.
    let ownedStartTime: Double
    /// Epoch seconds. See `ownedStartTime`.
    let ownedEndTime: Double
    let ownedStartZone: String?
    let ownedEndZone: String?
    let description: String?
    let timeBucketId: Int?
    let timeBucketName: String?
    let timeBucketCode: String?
    let timeBucketColor: String?
    let tags: [EntryTag]

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case startTime = "StartTime"
        case endTime = "EndTime"
        case ownedStartTime = "OwnedStartTime"
        case ownedEndTime = "OwnedEndTime"
        case ownedStartZone = "OwnedStartZone"
        case ownedEndZone = "OwnedEndZone"
        case description = "Description"
        case timeBucketId = "TimeBucketId"
        case timeBucketName = "TimeBucketName"
        case timeBucketCode = "TimeBucketCode"
        case timeBucketColor = "TimeBucketColor"
        case tags = "Tags"
    }

    var startDate: Date {
        Epoch.date(seconds: startTime)
    }

    var endDate: Date {
        Epoch.date(seconds: endTime)
    }

    /// Length of the stored entry in seconds — what a split divides.
    var duration: TimeInterval {
        endTime - startTime
    }

    var ownedStartDate: Date {
        Epoch.date(seconds: ownedStartTime)
    }

    var ownedEndDate: Date {
        Epoch.date(seconds: ownedEndTime)
    }

    /// Seconds the requested day counts — what a day's list shows and totals.
    var ownedDuration: TimeInterval {
        ownedEndTime - ownedStartTime
    }
}

/// In an extension, so the struct keeps its memberwise initializer.
extension Entry {
    /// For previews and tests: the owned part defaults to the whole entry.
    init(
        id: Int,
        startTime: Double,
        endTime: Double,
        ownedStartTime: Double? = nil,
        ownedEndTime: Double? = nil,
        ownedStartZone: String? = nil,
        ownedEndZone: String? = nil,
        description: String?,
        timeBucketId: Int?,
        timeBucketName: String?,
        timeBucketCode: String?,
        timeBucketColor: String?,
        tags: [EntryTag]
    ) {
        self.id = id
        self.startTime = startTime
        self.endTime = endTime
        self.ownedStartTime = ownedStartTime ?? startTime
        self.ownedEndTime = ownedEndTime ?? endTime
        self.ownedStartZone = ownedStartZone
        self.ownedEndZone = ownedEndZone
        self.description = description
        self.timeBucketId = timeBucketId
        self.timeBucketName = timeBucketName
        self.timeBucketCode = timeBucketCode
        self.timeBucketColor = timeBucketColor
        self.tags = tags
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(Int.self, forKey: .id)
        startTime = try container.decode(Double.self, forKey: .startTime)
        endTime = try container.decode(Double.self, forKey: .endTime)
        ownedStartTime = try container.decodeIfPresent(Double.self, forKey: .ownedStartTime) ?? startTime
        ownedEndTime = try container.decodeIfPresent(Double.self, forKey: .ownedEndTime) ?? endTime
        ownedStartZone = try container.decodeIfPresent(String.self, forKey: .ownedStartZone)
        ownedEndZone = try container.decodeIfPresent(String.self, forKey: .ownedEndZone)
        description = try container.decodeIfPresent(String.self, forKey: .description)
        timeBucketId = try container.decodeIfPresent(Int.self, forKey: .timeBucketId)
        timeBucketName = try container.decodeIfPresent(String.self, forKey: .timeBucketName)
        timeBucketCode = try container.decodeIfPresent(String.self, forKey: .timeBucketCode)
        timeBucketColor = try container.decodeIfPresent(String.self, forKey: .timeBucketColor)
        tags = try container.decode([EntryTag].self, forKey: .tags)
    }
}
