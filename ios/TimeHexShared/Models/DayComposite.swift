//
//  DayComposite.swift
//  TimeHex
//

import Foundation

/// One day's report, from `GET /api/composite/day?date=yyyy-MM-dd`.
///
/// Mirrors `DayCompositeView` in
/// `app/utils/server/services/interfaces/ICompositeService.ts`. Note the
/// members are **camelCase**: the reporting endpoints predate the PascalCase
/// view models and were left alone to avoid churning the web's chart pipeline.
///
/// The running flow is *not* included — this is what was actually logged. For a
/// live picture of today, `goal/progress` and `flow/current` are the endpoints
/// that fold the flow in.
nonisolated struct DayComposite: Decodable, Hashable, Sendable {
    let entries: [DayEntry]
    let goalStatuses: [DayGoalStatus]
    /// Overall goal completion for the day, 0–100 (it can exceed 100, and goes
    /// negative when goals run far past their maximums).
    let dayPercentage: Double

    /// An empty day, for the state before the first load lands.
    static let empty = DayComposite(entries: [], goalStatuses: [], dayPercentage: 0)

    /// Everything logged that day, in seconds.
    var trackedTotal: TimeInterval {
        entries.reduce(0) { $0 + $1.duration }
    }

    /// Time per bucket, largest first — the doughnut the web draws on its day
    /// page. Entries whose bucket was hard-deleted collapse into one
    /// "No bucket" slice rather than one slice each.
    var bucketTotals: [BucketSlice] {
        var totals: [Int?: BucketSlice] = [:]

        for entry in entries {
            let key = entry.timeBucketId
            var slice = totals[key] ?? BucketSlice(
                bucketId: key,
                code: entry.timeBucketCode ?? "—",
                name: entry.timeBucketName ?? "No bucket",
                color: entry.timeBucketColor,
                duration: 0
            )
            slice.duration += entry.duration
            totals[key] = slice
        }

        // Ties broken by code so the slice order — and therefore the chart's
        // colours and legend — is stable between refreshes.
        return totals.values.sorted {
            $0.duration == $1.duration ? $0.code < $1.code : $0.duration > $1.duration
        }
    }
}

/// The one-field body `GET /api/composite/percentage` returns.
nonisolated struct DayPercentage: Decodable, Hashable, Sendable {
    let percentage: Double
}

/// One bucket's share of a day, derived from that day's entries.
nonisolated struct BucketSlice: Identifiable, Hashable, Sendable {
    let bucketId: Int?
    let code: String
    let name: String
    let color: String?
    var duration: TimeInterval

    /// `-1` stands in for the hard-deleted bucket, which has no id of its own
    /// but is still one slice.
    var id: Int {
        bucketId ?? -1
    }
}

/// An entry as the reporting endpoints return it: snake_case, and without tags.
///
/// Mirrors `shared/types/dataTimeEntry.interface.ts`. Deliberately separate from
/// `Entry` (the PascalCase `EntryView` the tracking screens use) rather than
/// decoded into it — the shapes differ, and collapsing them would mean pretending
/// this one carries tags. The day screen fetches `entry/summary` for the list it
/// shows the user, and uses these only to total up buckets.
nonisolated struct DayEntry: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    /// Epoch seconds. `Double` because the reporting paths compute some
    /// timestamps with Luxon and they arrive fractional.
    let startTime: Double
    let endTime: Double
    /// The part of the entry the day counts under the account's Entry Day
    /// Ownership setting (clamped to the day under `split_time`). Older
    /// servers don't send it; it then falls back to the stored time.
    let ownedStartTime: Double
    let ownedEndTime: Double
    let description: String?
    let timeBucketId: Int?
    let timeBucketName: String?
    let timeBucketCode: String?
    let timeBucketColor: String?

    enum CodingKeys: String, CodingKey {
        case id
        case startTime = "start_time"
        case endTime = "end_time"
        case ownedStartTime = "owned_start_time"
        case ownedEndTime = "owned_end_time"
        case description
        case timeBucketId = "time_bucket_id"
        case timeBucketName = "time_bucket_name"
        case timeBucketCode = "time_bucket_code"
        case timeBucketColor = "time_bucket_color"
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(Int.self, forKey: .id)
        startTime = try container.decode(Double.self, forKey: .startTime)
        endTime = try container.decode(Double.self, forKey: .endTime)
        ownedStartTime = try container.decodeIfPresent(Double.self, forKey: .ownedStartTime) ?? startTime
        ownedEndTime = try container.decodeIfPresent(Double.self, forKey: .ownedEndTime) ?? endTime
        description = try container.decodeIfPresent(String.self, forKey: .description)
        timeBucketId = try container.decodeIfPresent(Int.self, forKey: .timeBucketId)
        timeBucketName = try container.decodeIfPresent(String.self, forKey: .timeBucketName)
        timeBucketCode = try container.decodeIfPresent(String.self, forKey: .timeBucketCode)
        timeBucketColor = try container.decodeIfPresent(String.self, forKey: .timeBucketColor)
    }

    /// Seconds the day counts: the owned part, so an entry split across two
    /// days is not totalled in full on both.
    var duration: TimeInterval {
        ownedEndTime - ownedStartTime
    }
}

/// A goal's outcome for one specific day.
///
/// Mirrors `shared/types/dataGoalStatus.interface.ts` (`composite/day`,
/// `composite/goals`).
nonisolated struct DayGoalStatus: Decodable, Identifiable, Hashable, Sendable {
    let goalId: Int
    let name: String
    let code: String
    let color: String
    /// Bounds in seconds, after any override for that day was applied.
    let min: Double?
    let max: Double?
    let status: GoalStatusValue
    let duration: Double
    let formattedDuration: String
    /// Set when a one-off override replaced the goal's range for this day.
    let overrideId: Int?
    let overrideReason: String?
    /// True on the day the goal was added or updated.
    let goalAddedUpdated: Bool

    var id: Int {
        goalId
    }

    /// Fraction of the way to the goal's minimum, clamped to 0...1. Nil when
    /// the goal has no minimum to fill toward.
    var fractionOfMinimum: Double? {
        guard let min, min > 0 else { return nil }
        return Swift.min(Swift.max(duration / min, 0), 1)
    }

    var asteriskReason: String? {
        GoalAsterisk.reason(
            overrideId: overrideId,
            overrideReason: overrideReason,
            addedUpdated: goalAddedUpdated
        )
    }
}
