//
//  CurrentFlow.swift
//  TimeHex
//

import Foundation

/// The currently running time session, from `GET /api/flow/current`.
///
/// Mirrors `shared/types/view/CurrentFlowView.ts`. This endpoint always returns
/// an object: when nothing is running every field is null and `IsRunning` is
/// false, so check `isRunning` rather than testing `id` for nil.
nonisolated struct CurrentFlow: Decodable, Hashable, Sendable {
    let id: Int?
    /// Epoch **seconds**.
    let startTime: Double?
    /// Seconds elapsed, computed server-side as `now - startTime`. Fractional,
    /// and stale the moment it arrives — drive the on-screen timer from
    /// `startDate` instead of counting up from this.
    let duration: Double?
    let description: String?
    let timeBucketId: Int?
    let timeBucketName: String?
    let timeBucketCode: String?
    let timeBucketColor: String?
    /// Duplicate of `timeBucketCode` kept for the web app's older bindings.
    let code: String?
    /// Pre-formatted "Bucket: 1h 2m" summary built server-side.
    let textVersion: String?
    let isRunning: Bool
    /// Tag *ids* only — unlike `Entry.tags`, this is not the expanded tag shape.
    var tags: [Int]

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case startTime = "StartTime"
        case duration = "Duration"
        case description = "Description"
        case timeBucketId = "TimeBucketId"
        case timeBucketName = "TimeBucketName"
        case timeBucketCode = "TimeBucketCode"
        case timeBucketColor = "TimeBucketColor"
        case code = "Code"
        case textVersion = "TextVersion"
        case isRunning = "IsRunning"
        case tags = "Tags"
    }

    var startDate: Date? {
        startTime.map { Epoch.date(seconds: $0) }
    }

    /// The start in whole epoch seconds, the form the server stores it in and
    /// the one its `expectedStartTime` guards compare against.
    var startSeconds: Int? {
        startTime.map { Int($0.rounded(.down)) }
    }

    /// Elapsed time recomputed against the device clock, so a view can tick
    /// without refetching.
    func elapsed(asOf now: Date = Date()) -> TimeInterval? {
        startDate.map { now.timeIntervalSince($0) }
    }

    /// The part of the elapsed time that belongs to the day `now` is in, which
    /// began at `dayStart`: what that day would own if the timer stopped now.
    /// Mirrors `ownedRunningFlow` in `entryOwnership.ts`. Zero when idle.
    func ownedElapsed(asOf now: Date, dayStart: Date, fillType: UserSettings.EntryFillType) -> TimeInterval {
        guard let startDate else { return 0 }
        let ownedStart: Date = switch fillType {
        case .endTime: startDate
        case .startTime: startDate >= dayStart ? startDate : now
        case .splitTime: max(startDate, dayStart)
        }
        return max(0, now.timeIntervalSince(ownedStart))
    }

    /// Drops tag ids removed from the account's catalog once a fresh catalog
    /// has loaded (`catalogVersion > 0`).
    func pruningTags(available tags: [Tag], catalogVersion: Int) -> CurrentFlow {
        guard catalogVersion > 0 else { return self }
        let validIds = Set(tags.map(\.id))
        var copy = self
        copy.tags = self.tags.filter { validIds.contains($0) }
        return copy
    }

    /// The "nothing is running" response, useful for previews and as a default.
    static let idle = CurrentFlow(
        id: nil,
        startTime: nil,
        duration: nil,
        description: nil,
        timeBucketId: nil,
        timeBucketName: nil,
        timeBucketCode: nil,
        timeBucketColor: nil,
        code: nil,
        textVersion: nil,
        isRunning: false,
        tags: []
    )
}
