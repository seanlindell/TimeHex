//
//  FlowActivityController.swift
//  TimeHex
//

import ActivityKit
import Foundation

/// Starts, updates, and ends the running flow's Live Activity.
///
/// Stateless on purpose: ActivityKit already keeps the list of live activities
/// per app, and it is shared by every process that runs TimeHex code, so
/// `Activity.activities` is a more reliable source of truth than anything this
/// type could cache. `sync(with:)` is idempotent — call it after *any* read of
/// the flow and the island ends up matching the server.
///
/// ### Staying honest about a flow stopped somewhere else
///
/// A flow can be stopped or switched from the web or another device, and
/// TimeHex has no push infrastructure (no APNs service on the Nuxt side), so
/// `pushType` is nil and nothing tells the device the moment it happens. Three
/// things close that gap instead:
///
/// - **Reconcile on read.** Every load of the flow — app launch, foregrounding,
///   pull-to-refresh, any mutation, any App Intent — calls `sync(with:)`, which
///   updates or ends the activity to match the server.
/// - **A background poll.** While an activity is showing, `FlowRefreshTask`
///   asks iOS to launch the app in the background every few minutes to do the
///   same read. The cadence is the system's to decide, and a background run can
///   update or end an activity but never start one; see that type for the
///   limits.
/// - **A stale date.** Each sync pushes it an hour out. Once it passes, the
///   Lock Screen and island say the reading may be out of date and offer a
///   refresh, rather than presenting a possibly-fictional timer as fact.
///
/// `pushType: .token` with a server-side APNs sender is still the real fix —
/// the server knows the moment a flow changes — and is the one piece of this
/// that needs backend work; it is noted as follow-up in the roadmap.
nonisolated enum FlowActivityController {
    /// How long an activity's content is presented as current. Every sync
    /// pushes the date out again, so this only bites when neither the app nor
    /// the background poll has looked at the flow for an hour.
    static let staleTolerance: TimeInterval = 60 * 60

    /// Whether the user has left Live Activities enabled for TimeHex.
    static var isEnabled: Bool {
        ActivityAuthorizationInfo().areActivitiesEnabled
    }

    private static var running: [Activity<FlowActivityAttributes>] {
        Activity<FlowActivityAttributes>.activities
    }

    /// Makes the Live Activity match `flow`: starts one, updates the running
    /// one, or ends it when `flow` is nil — and arms or disarms the background
    /// poll to match, since the poll only has a job while an activity shows.
    static func sync(with flow: TrackingSnapshot.Flow?, asOf now: Date = Date()) async {
        defer { FlowRefreshTask.reconcile(asOf: now) }

        guard let flow else {
            await endAll()
            return
        }

        let content = ActivityContent(
            state: FlowActivityAttributes.ContentState(flow),
            staleDate: now.addingTimeInterval(staleTolerance)
        )

        if let activity = running.first {
            await activity.update(content)
            // Defensive: two activities can only appear if a request raced an
            // existing one, and a duplicate island entry is worse than none.
            for extra in running.dropFirst() {
                await extra.end(nil, dismissalPolicy: .immediate)
            }
            return
        }

        guard isEnabled else { return }
        // Throws in a widget-extension process (only an app may start one),
        // from a background run (`ActivityAuthorizationError.visibility`: the
        // app has to be in the foreground or running a `LiveActivityIntent`),
        // and when the user has hit the system's activity limit. None is worth
        // failing a flow start over.
        _ = try? Activity.request(
            attributes: FlowActivityAttributes(),
            content: content,
            pushType: nil
        )
    }

    /// Ends every TimeHex activity immediately, rather than leaving the final
    /// frame on the Lock Screen: once the flow is stopped there is nothing left
    /// to say, and a lingering card reads as "still tracking".
    static func end() async {
        await endAll()
        FlowRefreshTask.reconcile()
    }

    private static func endAll() async {
        for activity in running {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}
