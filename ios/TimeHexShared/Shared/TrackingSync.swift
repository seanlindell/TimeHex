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
    /// not worth surfacing an error over. A successful flow read still updates the timer
    /// when other reads fail. A rejected credential clears the whole snapshot.
    @discardableResult
    static func refresh(
        client: APIClient,
        store: TrackingSnapshotStore = TrackingSnapshotStore(),
        claim: TrackingSnapshotStore.Claim? = nil
    ) async -> TrackingSnapshot? {
        let claim = claim ?? store.claim()
        let snapshot: TrackingSnapshot
        do {
            snapshot = try await TrackingSnapshotLoader(client: client).fetch { flow in
                await publish(flow: TrackingSnapshot.Flow(flow), store: store, claim: claim)
            }
        } catch APIError.unauthorized {
            await credentialRejected(store: store, claim: claim)
            return nil
        } catch {
            reloadWidgets()
            return nil
        }

        // The flow went out as it arrived; this adds the rest without writing
        // that older reading over whatever a stop or start published while the
        // reports were still loading.
        guard let saved = store.merge(.goals, claim: claim, {
            $0.goals = snapshot.goals
            $0.overallPercentage = snapshot.overallPercentage
            $0.quickStartBuckets = snapshot.quickStartBuckets
        }) else { return nil }
        reloadWidgets()
        return saved
    }

    /// Publishes a snapshot the caller already has, without a second round-trip.
    ///
    /// - Parameter claim: taken before the read that produced `snapshot`; see
    ///   `TrackingSnapshotStore`. Nothing is published when it has lapsed.
    @discardableResult
    static func apply(
        _ snapshot: TrackingSnapshot,
        store: TrackingSnapshotStore = TrackingSnapshotStore(),
        claim: TrackingSnapshotStore.Claim? = nil
    ) async -> Bool {
        guard store.save(snapshot, claim: claim) else { return false }
        await FlowActivityController.sync(with: snapshot.flow)
        reloadWidgets()
        return true
    }

    /// The Track tab's quick-start buckets, once its catalog and entries are in.
    /// Its flow went out on its own (`publish(flow:store:claim:)`) as soon as it
    /// was read, so a stop made meanwhile stays stopped.
    static func publish(
        quickStartBuckets orderedBuckets: [Bucket],
        store: TrackingSnapshotStore = TrackingSnapshotStore(),
        claim: TrackingSnapshotStore.Claim? = nil
    ) {
        let written = store.merge(.flow, claim: claim) {
            $0.quickStartBuckets = orderedBuckets.prefix(quickStartLimit).map(TrackingSnapshot.QuickStartBucket.init)
        }
        if written != nil {
            reloadWidgets()
        }
    }

    /// Publishes a flow read on its own — the path of the background poll and
    /// of the intents that only read, which have the flow and nothing else.
    ///
    /// The widgets are reloaded only when the flow actually changed: WidgetKit
    /// budgets reloads per day, and a poll that reloaded them every few minutes
    /// for identical content would spend that budget on nothing. Returns
    /// whether it changed, for the same reason.
    @discardableResult
    static func publish(
        flow: TrackingSnapshot.Flow?,
        store: TrackingSnapshotStore = TrackingSnapshotStore(),
        claim: TrackingSnapshotStore.Claim? = nil
    ) async -> Bool {
        let changed = store.load()?.flow != flow
        guard store.merge(.flow, claim: claim, { $0.flow = flow }) != nil else { return false }
        await FlowActivityController.sync(with: flow)
        if changed {
            reloadWidgets()
        }
        return changed
    }

    /// The background poll's read: `flow/current` alone, since the flow is all
    /// a Live Activity draws and a background run has thirty seconds. A failed
    /// read is swallowed like `refresh`'s — the cache and the activity keep
    /// their last reading, and the next run tries again — except a rejected
    /// token, which takes them down (`credentialRejected`).
    static func refreshFlow(client: APIClient, store: TrackingSnapshotStore = TrackingSnapshotStore()) async {
        let claim = store.claim()
        let flow: CurrentFlow
        do {
            flow = try await client.currentFlow()
        } catch APIError.unauthorized {
            await credentialRejected(store: store, claim: claim)
            return
        } catch {
            return
        }
        await publish(flow: TrackingSnapshot.Flow(flow), store: store, claim: claim)
    }

    /// The server refused the stored token: it was revoked from the web, or
    /// the account is gone. Nothing these surfaces show can be confirmed again
    /// with it, so the cached account data and the Live Activity are taken
    /// down rather than left ticking behind an "offline" badge — the widgets
    /// then say "Open TimeHex to sign in", and with no activity showing the
    /// background poll stops arming itself. The token stays: clearing it is
    /// the app's job, which it does on its own next 401.
    ///
    /// Does nothing when `claim` has lapsed — the rejected token is no longer
    /// the stored one, so the 401 is about a sign-in that already ended.
    ///
    /// - Parameter fromWidgetTimeline: the caller is the widget's own timeline
    ///   provider, which neither owns the Live Activity nor may ask for a
    ///   reload: `reloadAllTimelines()` from inside a timeline would run the
    ///   timeline again, get the same 401, and loop through the reload budget.
    /// - Returns: whether the claim was current and the surfaces were cleared.
    @discardableResult
    static func credentialRejected(
        store: TrackingSnapshotStore = TrackingSnapshotStore(),
        claim: TrackingSnapshotStore.Claim,
        fromWidgetTimeline: Bool = false
    ) async -> Bool {
        guard store.isCurrent(claim) else { return false }
        store.clear()
        guard !fromWidgetTimeline else { return true }
        await FlowActivityController.end()
        reloadWidgets()
        return true
    }

    /// The Goals tab's half of the same snapshot.
    static func publish(
        goals: [GoalProgress],
        overallPercentage: Double?,
        store: TrackingSnapshotStore = TrackingSnapshotStore(),
        claim: TrackingSnapshotStore.Claim? = nil
    ) {
        let written = store.merge(.goals, claim: claim) {
            $0.goals = goals.map(TrackingSnapshot.Goal.init)
            // Only overwritten when the (best-effort) percentage request
            // actually returned; a failed one shouldn't blank the ring.
            if let overallPercentage {
                $0.overallPercentage = overallPercentage
            }
        }
        if written != nil {
            reloadWidgets()
        }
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
