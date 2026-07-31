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
/// A flow can be stopped from the web or another device, and TimeHex has no
/// push infrastructure (no APNs service on the Nuxt side), so `pushType` is nil
/// and there is nothing to tell the device the session is over. The choice made
/// here is **reconcile-on-read plus a stale date**, not polling:
///
/// - every load of the flow — app launch, foregrounding, pull-to-refresh, any
///   mutation, any App Intent — calls `sync(with:)`, which ends an activity
///   whose flow is gone. In practice that closes the gap within seconds of the
///   user next looking at their phone.
/// - between those moments the activity carries a `staleDate`. Once it passes,
///   the Lock Screen and island views say the reading may be out of date rather
///   than presenting a possibly-fictional timer as fact.
///
/// Polling was rejected: a widget/activity process can't run a timer in the
/// background, so "polling" would mean background refresh tasks firing on the
/// system's schedule — the same latency as reconcile-on-read, for a battery and
/// complexity cost. `pushType: .token` with a server-side APNs sender is the
/// real fix and is the one piece of this that needs backend work; it is noted
/// as follow-up in the roadmap rather than faked here.
nonisolated enum FlowActivityController {
    /// How long an activity's content is presented as current. Every sync
    /// pushes the date out again, so this only bites when the app hasn't looked
    /// at the flow for an hour.
    static let staleTolerance: TimeInterval = 60 * 60

    /// Whether the user has left Live Activities enabled for TimeHex.
    static var isEnabled: Bool {
        ActivityAuthorizationInfo().areActivitiesEnabled
    }

    private static var running: [Activity<FlowActivityAttributes>] {
        Activity<FlowActivityAttributes>.activities
    }

    /// Makes the Live Activity match `flow`: starts one, updates the running
    /// one, or ends it when `flow` is nil.
    static func sync(with flow: TrackingSnapshot.Flow?, asOf now: Date = Date()) async {
        guard let flow else {
            await end()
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
        // Throws in a widget-extension process (only an app may start one) and
        // when the user has hit the system's activity limit. Neither is worth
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
        for activity in running {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}
