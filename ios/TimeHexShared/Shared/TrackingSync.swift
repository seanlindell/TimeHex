//
//  TrackingSync.swift
//  TimeHex
//

import Foundation
import WidgetKit

/// Pushes a fresh reading of the account out to every surface that isn't the
/// app's own UI: the cached snapshot, the Live Activity, and the widget
/// timelines.
///
/// Anything that changes a flow calls this — the Track tab, an App Intent from
/// Siri, a widget button — so there is exactly one description of "what happens
/// after the flow changes" instead of three that drift apart.
nonisolated enum TrackingSync {
    /// Re-reads the account and reconciles the shared surfaces with it.
    ///
    /// Failures are swallowed by design: this runs *after* the user's action
    /// already succeeded, and a Home Screen that updates a few minutes late is
    /// not worth surfacing an error over. The cached snapshot is left alone in
    /// that case rather than being cleared, so the widgets keep their last good
    /// data.
    @discardableResult
    static func refresh(client: APIClient, store: TrackingSnapshotStore = TrackingSnapshotStore()) async -> TrackingSnapshot? {
        guard let snapshot = try? await TrackingSnapshotLoader(client: client).fetch() else {
            reloadWidgets()
            return nil
        }

        await apply(snapshot, store: store)
        return snapshot
    }

    /// Publishes a snapshot the caller already has, without a second round-trip.
    static func apply(_ snapshot: TrackingSnapshot, store: TrackingSnapshotStore = TrackingSnapshotStore()) async {
        store.save(snapshot)
        await FlowActivityController.sync(with: snapshot.flow)
        reloadWidgets()
    }

    /// What the Track tab publishes after a load: it already has the flow and
    /// the buckets, and re-fetching the goals here would double the tab's
    /// request count for data the Goals tab is about to fetch anyway.
    static func publish(
        flow: TrackingSnapshot.Flow?,
        orderedBuckets: [Bucket],
        store: TrackingSnapshotStore = TrackingSnapshotStore()
    ) async {
        store.merge {
            $0.flow = flow
            $0.quickStartBuckets = orderedBuckets.prefix(quickStartLimit).map(TrackingSnapshot.QuickStartBucket.init)
        }
        await FlowActivityController.sync(with: flow)
        reloadWidgets()
    }

    /// The Goals tab's half of the same snapshot.
    static func publish(
        goals: [GoalProgress],
        overallPercentage: Double?,
        store: TrackingSnapshotStore = TrackingSnapshotStore()
    ) {
        store.merge {
            $0.goals = goals.map(TrackingSnapshot.Goal.init)
            // Only overwritten when the (best-effort) percentage request
            // actually returned; a failed one shouldn't blank the ring.
            if let overallPercentage {
                $0.overallPercentage = overallPercentage
            }
        }
        reloadWidgets()
    }

    /// How many buckets the quick-start widget can show at its largest size.
    private static let quickStartLimit = 4

    /// Sign-out: drop the cached account data and take the Live Activity down
    /// with it, so the next person to hold the phone sees neither.
    static func signOut(store: TrackingSnapshotStore = TrackingSnapshotStore()) async {
        store.clear()
        BucketRecents().clear()
        await FlowActivityController.end()
        reloadWidgets()
    }

    static func reloadWidgets() {
        WidgetCenter.shared.reloadAllTimelines()
    }
}
