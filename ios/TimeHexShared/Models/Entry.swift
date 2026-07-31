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

    /// Length of the entry in seconds.
    var duration: TimeInterval {
        endTime - startTime
    }
}
