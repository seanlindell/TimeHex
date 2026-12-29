//
//  FlowRefreshTask.swift
//  TimeHex
//

import ActivityKit
import BackgroundTasks
import Foundation

/// The background poll that keeps a showing Live Activity honest while the app
/// is closed.
///
/// A server set up for it pushes a flow stopped or switched on the web to the
/// activity itself. Many aren't: only the holder of the app's APNs key can push
/// to it, which a self-hosted server usually isn't. There the change would sit
/// unseen until the app was next opened. This asks iOS to launch the app in the
/// background every few minutes while an activity is showing, re-read the flow,
/// and update or end the activity to match. Beside a server that does push it
/// runs less often, as the check on a push that never arrived.
///
/// ### What iOS does and doesn't allow
///
/// - **The cadence is the system's, not ours.** `earliestBeginDate` is a floor:
///   iOS decides when — and whether — to run the task from how often the app is
///   used, battery, thermal state and network. A regularly used app typically
///   gets a run every fifteen minutes or so; an app the user force-quit, Low
///   Power Mode, or Background App Refresh being off gets none. Each run has
///   about thirty seconds.
/// - **A background run may update or end an activity, never start one.**
///   `Activity.request` from the background throws
///   `ActivityAuthorizationError.visibility`; only the foreground app or a
///   `LiveActivityIntent` may start one. Without push, a flow started on the
///   web therefore reaches the island the next time the user opens TimeHex or
///   runs the "Refresh Flow" action.
/// - **Nothing is scheduled while no activity is showing.** With nothing to
///   keep honest there is nothing to poll for, and the Home Screen widgets
///   already reload on their own timeline.
nonisolated enum FlowRefreshTask {
    /// The identifier named in `BGTaskSchedulerPermittedIdentifiers`, read back
    /// from the plist so it and the code can't name two different tasks, and
    /// derived from the bundle ID there so a fork's task follows its prefix.
    ///
    /// Nil in a process whose bundle has no such list — the widget extension —
    /// which is also a process the system refuses to schedule from, so every
    /// call below is a no-op there.
    static let identifier: String? =
        (Bundle.main.object(forInfoDictionaryKey: "BGTaskSchedulerPermittedIdentifiers") as? [String])?.first

    /// The floor between runs. "Every few minutes" is what someone watching the
    /// island wants; asking for less would only be ignored, and asking for more
    /// would make the island later than iOS was willing to let it be.
    static let interval: TimeInterval = 5 * 60

    /// The same while the server pushes to the showing activity. Runs are
    /// rationed, so they are worth keeping for when they are the only news.
    static let pushedInterval: TimeInterval = 30 * 60

    /// Registers the handler the system launches the app for. Has to run
    /// before the app finishes launching, which is why `AppDelegate` calls it.
    static func register() {
        guard let identifier else { return }

        BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: nil) { task in
            let work = Task {
                await run()
                task.setTaskCompleted(success: !Task.isCancelled)
            }
            task.expirationHandler = {
                work.cancel()
            }
        }
    }

    static func shouldPoll(_ states: [ActivityState]) -> Bool {
        states.contains(where: \.takesUpdates)
    }

    /// Keeps the schedule in step with ActivityKit: one pending request while
    /// an activity is showing, none otherwise. Idempotent, so it is safe to
    /// call after every sync — a resubmit only pushes the earliest date out.
    static func reconcile(asOf now: Date = Date()) {
        guard let identifier else { return }

        guard shouldPoll(Activity<FlowActivityAttributes>.activities.map(\.activityState)) else {
            BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier)
            return
        }

        let request = BGAppRefreshTaskRequest(identifier: identifier)
        request.earliestBeginDate = now.addingTimeInterval(FlowActivityController.isPushed ? pushedInterval : interval)
        // Refused when the identifier isn't the plist's, when the handler isn't
        // registered yet, and always in the Simulator (`.unavailable`, even
        // with Background App Refresh on — only a device schedules). None is
        // worth failing the caller's flow change over; the activity's stale
        // date covers a poll that never got armed.
        try? BGTaskScheduler.shared.submit(request)
    }

    /// One background run: re-read the flow and reconcile the activity with
    /// it. `register` cancels the surrounding task when the time is up, which
    /// `URLSession` honours.
    static func run() async {
        // Re-armed whatever happens below — a read that failed for lack of
        // network is exactly the case that wants another try in a few minutes.
        // A successful sync reconciles too; the second submit only repeats it.
        defer { reconcile() }

        guard let client = SharedAPIClient.make() else {
            // Signed out — or the token is unreadable because the phone hasn't
            // been unlocked since a reboot. Neither is a reason to touch the
            // activity: sign-out already ended it, and the other clears itself.
            return
        }
        await TrackingSync.refreshFlow(client: client)
    }
}
