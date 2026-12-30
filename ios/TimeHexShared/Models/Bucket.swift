//
//  Bucket.swift
//  TimeHex
//

import Foundation

/// A time bucket — the category a flow or entry is logged against.
///
/// Mirrors `shared/types/service/Bucket.ts` (`GET /api/bucket/all`,
/// `GET /api/bucket/alldeleted`, `GET /api/bucket/[id]`).
nonisolated struct Bucket: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    let name: String
    let code: String
    /// CSS color string as entered on the web (`#RRGGBB`); see `Color(hex:)`.
    let color: String
    let userId: Int
    let deleted: Bool

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case name = "Name"
        case code = "Code"
        case color = "Color"
        case userId = "UserId"
        case deleted = "Deleted"
    }
}

/// What a permanent bucket delete would take with it, from
/// `GET /api/bucket/deleteimpact/[id]`.
///
/// Mirrors `shared/types/view/BucketDeleteImpactView.ts`. The endpoint answers
/// `null` for a bucket that is not soft-deleted, so decode it as an optional —
/// only a soft-deleted bucket can be permanently deleted.
nonisolated struct BucketDeleteImpact: Decodable, Hashable, Sendable {
    /// Entries that would be deleted along with the bucket.
    let entryCount: Int
    /// Whether a timer is currently running on this bucket (erased without saving an entry).
    let hasRunningTimer: Bool

    init(entryCount: Int, hasRunningTimer: Bool = false) {
        self.entryCount = entryCount
        self.hasRunningTimer = hasRunningTimer
    }

    enum CodingKeys: String, CodingKey {
        case entryCount = "EntryCount"
        case hasRunningTimer = "HasRunningTimer"
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        entryCount = try container.decode(Int.self, forKey: .entryCount)
        hasRunningTimer = try container.decodeIfPresent(Bool.self, forKey: .hasRunningTimer) ?? false
    }
}

/// Per-bucket totals from `GET /api/bucket/totals`.
///
/// Mirrors `shared/types/view/BucketTotalView.ts`. The name/code/color columns
/// are nullable here because the totals query left-joins buckets, so time
/// logged against a since-deleted bucket still shows up with no bucket detail.
nonisolated struct BucketTotal: Decodable, Identifiable, Hashable, Sendable {
    let timeBucketId: Int
    let name: String?
    let code: String?
    let color: String?
    /// Total tracked time, in seconds.
    let totalDuration: Double

    var id: Int {
        timeBucketId
    }

    enum CodingKeys: String, CodingKey {
        case timeBucketId = "TimeBucketId"
        case name = "Name"
        case code = "Code"
        case color = "Color"
        case totalDuration = "TotalDuration"
    }
}
