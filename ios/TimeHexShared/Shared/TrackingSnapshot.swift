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
        /// Progress toward the goal's minimum, 0...1, or nil when it has none.
        var fractionOfMinimum: Double?
        var formattedDuration: String
    }

    nonisolated struct QuickStartBucket: Codable, Hashable, Sendable, Identifiable {
        var id: Int
        var name: String
        var code: String
        var colorHex: String
    }

    static let empty = TrackingSnapshot(
        flow: nil,
        goals: [],
        overallPercentage: nil,
        quickStartBuckets: [],
        capturedAt: .distantPast
    )

    /// When the given part was captured, so a stale render of it can say so.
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
            formattedDuration: progress.formattedDuration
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
nonisolated struct TrackingSnapshotStore: @unchecked Sendable {
    private static let key = "timehex.trackingSnapshot"

    private let defaults: UserDefaults

    init(defaults: UserDefaults = AppGroup.defaults) {
        self.defaults = defaults
    }

    func load() -> TrackingSnapshot? {
        guard let data = defaults.data(forKey: Self.key) else { return nil }
        return try? JSONDecoder().decode(TrackingSnapshot.self, from: data)
    }

    func save(_ snapshot: TrackingSnapshot) {
        guard let data = try? JSONEncoder().encode(snapshot) else { return }
        defaults.set(data, forKey: Self.key)
    }

    /// Updates one part of the stored snapshot, keeping the rest.
    ///
    /// The app refreshes the flow and the goals on different screens, and
    /// re-fetching the other half just to write a whole snapshot would double
    /// the request count of every tab. `capturedAt` is bumped either way: it
    /// records when the app last confirmed *anything* with the server. Only
    /// the stamp of `part` moves with it; the other part keeps its own, so a
    /// widget's "may be out of date" hint is about the data that widget draws.
    @discardableResult
    func merge(
        _ part: TrackingSnapshot.Part,
        now: Date = Date(),
        _ transform: (inout TrackingSnapshot) -> Void
    ) -> TrackingSnapshot {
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
        save(snapshot)
        return snapshot
    }

    /// Called at sign-out: the next account must not inherit the previous one's
    /// buckets and goals on the Home Screen.
    func clear() {
        defaults.removeObject(forKey: Self.key)
    }
}

// MARK: - Preview data

extension TrackingSnapshot {
    /// Plausible data for the widget gallery and Xcode previews. Never shown to
    /// a signed-in user: `getSnapshot` only uses it for `context.isPreview`.
    nonisolated static let preview = TrackingSnapshot(
        flow: Flow(
            bucketId: 1,
            bucketName: "Deep Work",
            colorHex: "#22c55e",
            description: nil,
            startedAt: Date().addingTimeInterval(-3725)
        ),
        goals: [
            Goal(
                id: 1,
                name: "Deep Work",
                code: "DW",
                colorHex: "#22c55e",
                status: .incomplete,
                fractionOfMinimum: 0.62,
                formattedDuration: "2h 29m"
            ),
            Goal(
                id: 2,
                name: "Reading",
                code: "RD",
                colorHex: "#3b82f6",
                status: .complete,
                fractionOfMinimum: 1,
                formattedDuration: "45m"
            ),
            Goal(
                id: 3,
                name: "Email",
                code: "EM",
                colorHex: "#f59e0b",
                status: .over,
                fractionOfMinimum: 1,
                formattedDuration: "1h 10m"
            ),
        ],
        overallPercentage: 68,
        quickStartBuckets: [
            QuickStartBucket(id: 1, name: "Deep Work", code: "DW", colorHex: "#22c55e"),
            QuickStartBucket(id: 2, name: "Reading", code: "RD", colorHex: "#3b82f6"),
            QuickStartBucket(id: 3, name: "Email", code: "EM", colorHex: "#f59e0b"),
            QuickStartBucket(id: 4, name: "Admin", code: "AD", colorHex: "#a855f7"),
        ],
        capturedAt: Date()
    )
}
