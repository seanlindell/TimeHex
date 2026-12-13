//
//  GoalProgressStore.swift
//  TimeHex
//

import Foundation
import Observation

/// State for the Goals tab: today's per-goal progress and the day's overall
/// completion percentage.
///
/// The two come from different endpoints because no single one returns both.
/// `goal/progress` gives the per-goal breakdown *including* the running flow's
/// elapsed time; `composite/percentage` gives the overall figure — the same
/// number the web dashboard's Goal Progress circle shows — which the client
/// cannot compute for itself, since the formula weights each goal and
/// `GoalProgressView` doesn't carry weights.
///
/// One consequence worth knowing: while a flow is running the per-goal rings
/// are ahead of the headline percentage, which only catches up once the flow is
/// stopped and becomes an entry. That is the same lag the web has.
///
/// Read-only, like every M4 screen — goal editing arrives in M6.
@MainActor
@Observable
final class GoalProgressStore {
    private(set) var goals: [GoalProgress] = []
    private(set) var dayPercentage: Double?

    /// False until a load has succeeded once, so the view can tell "no goals
    /// set up" from "nothing fetched yet".
    private(set) var hasLoaded = false
    private(set) var loadError: APIError?

    private let client: APIClient
    private let connectivity: any ConnectivityReporting
    private let snapshotStore: TrackingSnapshotStore

    init(
        client: APIClient,
        connectivity: any ConnectivityReporting,
        snapshotStore: TrackingSnapshotStore = TrackingSnapshotStore()
    ) {
        self.client = client
        self.connectivity = connectivity
        self.snapshotStore = snapshotStore
    }

    var isOffline: Bool {
        !connectivity.isOnline || loadError?.isOffline == true
    }

    /// How many goals are currently met — the headline the rings summarize.
    var metCount: Int {
        goals.filter(\.status.isMet).count
    }

    /// Reloads both halves. Like the Track tab, a failure keeps the last good
    /// data on screen rather than blanking it.
    func load() async {
        let claim = snapshotStore.claim()
        do {
            async let goalsRequest = client.goalProgress()
            async let percentageRequest = client.todayPercentage()

            (goals, dayPercentage) = try await (goalsRequest, percentageRequest)

            loadError = nil
            hasLoaded = true

            // The goal-completion widget draws from the App Group cache when it
            // can't reach the server, so every successful load refills it.
            TrackingSync.publish(goals: goals, overallPercentage: dayPercentage, store: snapshotStore, claim: claim)
        } catch is CancellationError {
            // Cancelled by the view, not failed: keep the screen as it is.
        } catch let error as APIError {
            loadError = error
        } catch {
            loadError = .transport(code: .unknown)
        }
    }
}
