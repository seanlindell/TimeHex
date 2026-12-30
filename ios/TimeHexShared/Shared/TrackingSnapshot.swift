//
//  TrackingSnapshot.swift
//  TimeHex
//

import Foundation

/// The last known state of the account, small enough to keep in the App Group.
///
/// This is a **cache, not a source of truth**: the widget timeline always tries
/// the API first and only falls back to this. It exists so a reload that lands
/// with no network — or before the user has opened the app since a reboot —
/// draws yesterday's-looking data with a timestamp instead of an empty box.
///
/// Deliberately its own flat shape rather than the API models: those decode
/// PascalCase wire keys, carry fields no widget draws, and would tie the cache
/// format to the server's.
nonisolated struct TrackingSnapshot: Codable, Hashable, Sendable {
    var flow: Flow?
    var goals: [Goal]
    /// Today's overall goal-completion percentage (`composite/percentage`), on
    /// the same 0–100 scale the web dashboard shows. Can exceed 100 or go
    /// negative when goals run past their maximums.
    var overallPercentage: Double?
    /// Buckets offered as quick-start buttons, already in picker order.
    var quickStartBuckets: [QuickStartBucket]
    /// When the app last confirmed *anything* with the server.
    var capturedAt: Date
    /// When each part was last confirmed. The Track tab, the Goals tab and the
    /// background poll each write one part, so one timestamp can't describe
    /// both. Nil in a cache written before these existed, and in a snapshot
    /// built as a whole, where `capturedAt` speaks for both parts. Read them
    /// through `capturedAt(of:)`.
    var flowCapturedAt: Date?
    var goalsCapturedAt: Date?

    /// The parts of a snapshot that are fetched, and so age, separately.
    nonisolated enum Part: Sendable {
        /// The flow and the quick-start buckets: what the Current Flow widget draws.
        case flow
        /// The goals and the overall percentage: what the Goal Completion widget draws.
        case goals
    }

    nonisolated struct Flow: Codable, Hashable, Sendable {
        var bucketId: Int?
        var bucketName: String
        var colorHex: String?
        var description: String?
        var startedAt: Date
    }

    nonisolated struct Goal: Codable, Hashable, Sendable, Identifiable {
        var id: Int
        var name: String
        var code: String
        var colorHex: String
        var status: GoalStatusValue
        var fractionOfMinimum: Double?
        var formattedDuration: String
        /// Seconds tracked toward this goal today, and its active daily bounds.
        /// Optional so a snapshot cached by a previous build still decodes.
        var duration: Double?
        var minimum: Double?
        var maximum: Double?

        /// Fill fraction (0...1) for a progress bar.
        ///
        /// Goals with a maximum fill against that maximum (so a max-only or
        /// bounded goal shows how much of the allowance is used, and fills to 1
        /// when over). Goals with only a minimum fill toward that minimum.
        /// Legacy caches without `duration`/`maximum` and unbounded goals fill
        /// when met or over, otherwise `fractionOfMinimum ?? 0`.
        var barFraction: Double {
            if status == .over {
                return 1
            }
            if let maximum, maximum > 0, let duration {
                return min(max(duration / maximum, 0), 1)
            }
            return status.isMet ? 1 : fractionOfMinimum ?? 0
        }

        /// Where the minimum sits on a bar scaled to `maximum`, when the goal
        /// has both bounds and `0 < minimum < maximum`. Nil otherwise.
        var minimumMarkFraction: Double? {
            guard let minimum, let maximum, minimum > 0, maximum > 0, minimum < maximum else {
                return nil
            }
            return minimum / maximum
        }
    }

    nonisolated struct QuickStartBucket: Codable, Hashable, Sendable, Identifiable {
        var id: Int
        var name: String
        var code: String
        var colorHex: String
    }

    var displayPercentage: Double? {
        goals.isEmpty ? nil : overallPercentage
    }

    static let empty = TrackingSnapshot(
        flow: nil,
        goals: [],
        overallPercentage: nil,
        quickStartBuckets: [],
        capturedAt: .distantPast
    )

    /// When the given part was captured, so a stale render of it can say so.
    func cacheDate(for part: Part) -> Date? {
        let date = capturedAt(of: part)
        return date == .distantPast ? nil : date
    }

    func capturedAt(of part: Part) -> Date {
        switch part {
        case .flow: flowCapturedAt ?? capturedAt
        case .goals: goalsCapturedAt ?? capturedAt
        }
    }

    /// True once the snapshot is old enough that the widget should say so
    /// rather than presenting it as current.
    func isStale(asOf now: Date = Date(), tolerance: TimeInterval = 60 * 60) -> Bool {
        now.timeIntervalSince(capturedAt) > tolerance
    }
}

// MARK: - Building from API models

extension TrackingSnapshot {
    /// Folds a set of freshly fetched API models into a snapshot.
    ///
    /// `buckets` arrive already ordered — the caller owns picker order, since
    /// the app and the widget both read the same recents list.
    nonisolated init(
        flow: CurrentFlow,
        goals: [GoalProgress],
        overallPercentage: Double?,
        orderedBuckets: [Bucket],
        quickStartLimit: Int = 4,
        capturedAt: Date = Date()
    ) {
        self.init(
            flow: Flow(flow),
            goals: goals.map(Goal.init),
            overallPercentage: overallPercentage,
            quickStartBuckets: orderedBuckets.prefix(quickStartLimit).map(QuickStartBucket.init),
            capturedAt: capturedAt,
            flowCapturedAt: capturedAt,
            goalsCapturedAt: capturedAt
        )
    }
}

extension TrackingSnapshot.Flow {
    /// Nil unless something is actually running *and* the server told us when it
    /// started — the elapsed time is drawn from `startedAt`, so a flow without
    /// one has nothing to show.
    nonisolated init?(_ flow: CurrentFlow) {
        guard flow.isRunning, let startedAt = flow.startDate else { return nil }

        self.init(
            bucketId: flow.timeBucketId,
            bucketName: flow.timeBucketName ?? "Tracking",
            colorHex: flow.timeBucketColor,
            description: flow.description?.isEmpty == false ? flow.description : nil,
            startedAt: startedAt
        )
    }
}

extension TrackingSnapshot.Goal {
    nonisolated init(_ progress: GoalProgress) {
        self.init(
            id: progress.goalId,
            name: progress.name,
            code: progress.code,
            colorHex: progress.color,
            status: progress.status,
            fractionOfMinimum: progress.fractionOfMinimum,
            formattedDuration: progress.formattedDuration,
            duration: progress.duration,
            minimum: progress.min,
            maximum: progress.max
        )
    }

    /// A given day's outcome, which the watch draws the way it draws today's.
    nonisolated init(_ status: DayGoalStatus) {
        self.init(
            id: status.goalId,
            name: status.name,
            code: status.code,
            colorHex: status.color,
            status: status.status,
            fractionOfMinimum: status.fractionOfMinimum,
            formattedDuration: status.formattedDuration,
            duration: status.duration,
            minimum: status.min,
            maximum: status.max
        )
    }
}

extension TrackingSnapshot.QuickStartBucket {
    nonisolated init(_ bucket: Bucket) {
        self.init(id: bucket.id, name: bucket.name, code: bucket.code, colorHex: bucket.color)
    }
}

// MARK: - Storage

/// Reads and writes the snapshot in the App Group.
///
/// `UserDefaults` rather than a file: the payload is a couple of kilobytes, and
/// the widget process needs a consistent read without any locking of its own.
///
/// ### Whose snapshot it is
///
/// The cache is filed under the sign-in that wrote it (`DeviceToken.owner`),
/// and is only read back while that sign-in is current. Sign-out clears it, but
/// a read started before sign-out — a widget timeline, an intent, a tab's load
/// — can finish afterwards, and without this it would write the old account's
/// flow and goals back for the next person to see. So a writer takes a `Claim`
/// *before* its network read and hands it to the write, and a write whose
/// claim is no longer current is dropped.
nonisolated struct TrackingSnapshotStore: @unchecked Sendable {
    private static let key = "timehex.trackingSnapshot"
    private static let ownerKey = "timehex.trackingSnapshotOwner"

    /// Who the cache belongs to at the moment a read started. Opaque on
    /// purpose: take one with `claim()` and pass it back to the write.
    nonisolated struct Claim: Equatable, Sendable {
        fileprivate let owner: String?
    }

    private let defaults: UserDefaults
    private let currentOwner: @Sendable () -> String?

    /// - Parameter currentOwner: the signed-in owner right now. Defaults to the
    ///   shared keychain's token; tests pass their own.
    init(
        defaults: UserDefaults = AppGroup.defaults,
        currentOwner: @escaping @Sendable () -> String? = { KeychainDeviceTokenStore().load()?.owner }
    ) {
        self.defaults = defaults
        self.currentOwner = currentOwner
    }

    /// Take this before a network read whose result will be written here.
    func claim() -> Claim {
        Claim(owner: currentOwner())
    }

    /// Whether a write made under `claim` would still be accepted.
    func isCurrent(_ claim: Claim) -> Bool {
        claim.owner == currentOwner()
    }

    /// The stored snapshot, or nil when there is none or it was written for a
    /// sign-in that is no longer current.
    func load() -> TrackingSnapshot? {
        guard let data = defaults.data(forKey: Self.key) else { return nil }
        // A cache written before owners were recorded has none, and is read as
        // it always was; the next write files it.
        if let owner = defaults.string(forKey: Self.ownerKey), owner != currentOwner() {
            return nil
        }
        return try? JSONDecoder().decode(TrackingSnapshot.self, from: data)
    }

    /// - Parameter claim: taken before the read that produced `snapshot`. Nil
    ///   means "as of now", for a snapshot that involved no read.
    /// - Returns: false when the write was dropped because the sign-in changed.
    @discardableResult
    func save(_ snapshot: TrackingSnapshot, claim: Claim? = nil) -> Bool {
        let owner = currentOwner()
        if let claim, claim.owner != owner {
            return false
        }
        guard let data = try? JSONEncoder().encode(snapshot) else { return false }
        defaults.set(data, forKey: Self.key)
        if let owner {
            defaults.set(owner, forKey: Self.ownerKey)
        } else {
            defaults.removeObject(forKey: Self.ownerKey)
        }
        return true
    }

    /// Updates one part of the stored snapshot, keeping the rest.
    ///
    /// The app refreshes the flow and the goals on different screens, and
    /// re-fetching the other half just to write a whole snapshot would double
    /// the request count of every tab. `capturedAt` is bumped either way: it
    /// records when the app last confirmed *anything* with the server. Only
    /// the stamp of `part` moves with it; the other part keeps its own, so a
    /// widget's "may be out of date" hint is about the data that widget draws.
    ///
    /// - Returns: the snapshot written, or nil when `claim` is no longer
    ///   current and nothing was.
    @discardableResult
    func merge(
        _ part: TrackingSnapshot.Part,
        claim: Claim? = nil,
        now: Date = Date(),
        _ transform: (inout TrackingSnapshot) -> Void
    ) -> TrackingSnapshot? {
        if let claim, !isCurrent(claim) {
            return nil
        }
        var snapshot = TrackingSnapshot.empty
        if let stored = load() {
            snapshot = stored
            // Pinned before `capturedAt` moves: for a part with no stamp of
            // its own, the old `capturedAt` is the latest it can have been read.
            snapshot.flowCapturedAt = stored.capturedAt(of: .flow)
            snapshot.goalsCapturedAt = stored.capturedAt(of: .goals)
        }
        transform(&snapshot)
        switch part {
        case .flow: snapshot.flowCapturedAt = now
        case .goals: snapshot.goalsCapturedAt = now
        }
        snapshot.capturedAt = now
        guard save(snapshot, claim: claim) else { return nil }
        return snapshot
    }

    /// Called at sign-out: the next account must not inherit the previous one's
    /// buckets and goals on the Home Screen.
    func clear() {
        defaults.removeObject(forKey: Self.key)
        defaults.removeObject(forKey: Self.ownerKey)
    }
}
