//
//  FlowActivityController.swift
//  TimeHex
//

import ActivityKit
import Foundation
import os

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
/// A flow can be stopped or switched from the web or another device. A server
/// set up for it pushes the change to the activity within seconds, and starts
/// one here for a flow started elsewhere (`PushService` on the server;
/// `FlowPushRegistrar` gives it the tokens). Neither can be counted on: a
/// self-hosted server usually can't push to the published app, and Apple
/// promises no push arrives. So three things keep working without it:
///
/// - **Reconcile on read.** Every load of the flow — app launch, foregrounding,
///   pull-to-refresh, any mutation, any App Intent — calls `sync(with:)`, which
///   updates or ends the activity to match the server.
/// - **A background poll.** While an activity is showing, `FlowRefreshTask`
///   asks iOS to launch the app in the background every few minutes to do the
///   same read. The cadence is the system's to decide, and a background run can
///   update or end an activity but never start one; see that type for the
///   limits.
/// - **A stale date.** Each sync pushes it an hour out, or four where the
///   server pushes to this activity. Once it passes, the Lock Screen and island
///   say the reading may be out of date and offer a refresh, rather than
///   presenting a possibly-fictional timer as fact.
///
/// ### Tracking that outlives its activity
///
/// iOS ends every Live Activity eight hours after it was requested. The clock
/// is the activity's, not the flow's: a switch of bucket updates the activity
/// in place, so a day of back-to-back flows is one activity, and it ends in
/// the middle of a flow whose own timer may read twenty minutes. The island
/// lets go of an ended activity at once, but its card stays on the Lock Screen
/// for up to four more hours, and stays in `Activity.activities`, in a state
/// that ignores every update. Two rules keep that from being what the user
/// looks at:
///
/// - **Renewal.** Once an activity is `renewalAge` old, the next sync that is
///   allowed to start one replaces it, so the clock starts again long before
///   it runs out.
/// - **Replacement.** An activity that has ended all the same is replaced
///   rather than updated.
///
/// Both need the right to start an activity, which a background run doesn't
/// have. There an old activity is updated as before, and an ended card stays
/// for as long as it still describes the flow — its timer counts on, and its
/// buttons are intents that may do the replacing — and is dismissed once it
/// doesn't.
nonisolated enum FlowActivityController {
    typealias Content = ActivityContent<FlowActivityAttributes.ContentState>

    /// How long an activity's content is presented as current. Every sync
    /// pushes the date out again, so this only bites when neither the app nor
    /// the background poll has looked at the flow for an hour.
    static let staleTolerance: TimeInterval = 60 * 60

    /// The same for an activity the server pushes to, where hearing nothing
    /// means nothing has changed. The server sends this date with its updates
    /// (`UPDATED_STALE_SECONDS` in `ApnsLiveActivityChannel.ts`).
    static let pushedStaleTolerance: TimeInterval = 4 * 60 * 60

    /// Whether the user has left Live Activities enabled for TimeHex.
    static var isEnabled: Bool {
        ActivityAuthorizationInfo().areActivitiesEnabled
    }

    /// How old an activity gets before a sync replaces it with a new one. Half
    /// the system's eight hours: renewing is only possible while the app is in
    /// the foreground or an intent runs, so the window it has to land in
    /// should be as long as the life it buys.
    static let renewalAge: TimeInterval = 4 * 60 * 60

    private static var showing: [Activity<FlowActivityAttributes>] {
        Activity<FlowActivityAttributes>.activities
    }

    /// The activity that follows the flow: the youngest that takes updates.
    static var current: Activity<FlowActivityAttributes>? {
        current(of: showing, asOf: Date()) as? Activity<FlowActivityAttributes>
    }

    /// The youngest, so that a sync which follows a renewal settles on the
    /// activity the renewal started, whatever order ActivityKit lists them.
    private static func current(
        of showing: [any FlowActivityHandle],
        asOf now: Date
    ) -> (any FlowActivityHandle)? {
        showing
            .filter(\.activityState.takesUpdates)
            .min { $0.age(asOf: now) < $1.age(asOf: now) }
    }

    /// Whether the server will push the next change to the showing activity.
    static var isPushed: Bool {
        FlowPushRegistrationStore().covers(current?.pushToken)
    }

    /// Held while a sync reads the activities and decides, which includes
    /// starting one. Syncs arrive from the app, from intents and from the
    /// background poll, on different threads, and two that both found the
    /// same old activity would each start its replacement.
    private static let deciding = NSLock()

    /// Makes the Live Activity match `flow`: starts one, updates the running
    /// one, or ends it when `flow` is nil — and arms or disarms the background
    /// poll to match, since the poll only has a job while an activity shows.
    static func sync(with flow: TrackingSnapshot.Flow?, asOf now: Date = Date()) async {
        defer { FlowRefreshTask.reconcile(asOf: now) }

        var started = false
        let (found, steps) = deciding.withLock {
            let found = showing
            let steps = plan(found, with: flow, isPushed: isPushed, asOf: now) { content in
                started = start(content, at: now)
                return started
            }
            return (found, steps)
        }

        let summary = found.map { "\($0.activityState), \(Int($0.age(asOf: now) / 60)) min old" }
        log.notice("""
        sync: flow \(flow == nil ? "stopped" : "running", privacy: .public); \
        found [\(summary.joined(separator: "; "), privacy: .public)]; \
        started \(started, privacy: .public), updating \(steps.update != nil, privacy: .public), \
        dismissing \(steps.dismiss.count, privacy: .public)
        """)
        await steps.run()
    }

    /// One line per sync, readable in Console without a debugger: a card that
    /// has stopped following the flow is an hours-later, on-a-device kind of
    /// fault, and what the sync found and did is the evidence for it.
    private static let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "TimeHex", category: "live-activity")

    /// What is left to do once a sync has decided: the one activity to update,
    /// and the ones to take off the screen.
    nonisolated struct Steps {
        var update: (activity: any FlowActivityHandle, content: Content)?
        var dismiss: [any FlowActivityHandle] = []

        /// `.immediate` takes a card off the Lock Screen too, rather than
        /// leaving its final frame there, and works on an activity that has
        /// already ended.
        func run() async {
            if let update {
                await update.activity.update(update.content)
            }
            for activity in dismiss {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }

    /// The rules of `sync(with:)`, over activities and a way to start one that
    /// the caller supplies: ActivityKit starts nothing in a test host, and
    /// these are the rules a test has to be able to hold still.
    static func plan(
        _ showing: [any FlowActivityHandle],
        with flow: TrackingSnapshot.Flow?,
        isPushed: Bool = false,
        asOf now: Date,
        start: (Content) -> Bool
    ) -> Steps {
        guard let flow else {
            return Steps(dismiss: showing)
        }

        let state = FlowActivityAttributes.ContentState(flow)
        let current = current(of: showing, asOf: now)

        // A new activity is wanted when nothing showing takes an update, and
        // when what does is old enough to renew. The others are dismissed
        // only once it has started, so a start that is refused costs nothing.
        // It gets the shorter stale date whatever the old one had: the server
        // has yet to be given its token.
        let isDue = current.map { $0.age(asOf: now) >= renewalAge } ?? true
        if isDue, start(Content(state: state, staleDate: now.addingTimeInterval(staleTolerance))) {
            return Steps(dismiss: showing)
        }

        guard let current else {
            // Only ended cards, and nothing to replace them with.
            return Steps(dismiss: showing.filter { $0.content.state != state })
        }

        // Dismissed beside it: ended cards, and defensively any second
        // activity, since a duplicate island entry is worse than none.
        let tolerance = isPushed ? pushedStaleTolerance : staleTolerance
        let content = Content(state: state, staleDate: now.addingTimeInterval(tolerance))
        return Steps(update: (current, content), dismiss: showing.filter { $0 !== current })
    }

    /// Ends every TimeHex activity immediately: once the flow is stopped there
    /// is nothing left to say, and a lingering card reads as "still tracking".
    static func end() async {
        await Steps(dismiss: showing).run()
        FlowRefreshTask.reconcile()
    }

    private static func start(_ content: Content, at now: Date) -> Bool {
        guard isEnabled else { return false }
        // Throws in a widget-extension process (only an app may start one),
        // from a background run (`ActivityAuthorizationError.visibility`: the
        // app has to be in the foreground or running a `LiveActivityIntent`),
        // and when the user has hit the system's activity limit. None is worth
        // failing a flow start over.
        let attributes = FlowActivityAttributes(requestedAt: now)
        // Asking for a push token is refused in a build signed without the
        // push entitlement, which a fork's may be. The activity matters more.
        let activity = (try? Activity.request(attributes: attributes, content: content, pushType: .token))
            ?? (try? Activity.request(attributes: attributes, content: content, pushType: nil))
        return activity != nil
    }
}

/// What `FlowActivityController` asks of an activity. `Activity` is the one
/// implementation in the app; the tests bring their own.
nonisolated protocol FlowActivityHandle: AnyObject {
    var activityState: ActivityState { get }
    /// When it was requested; see `FlowActivityAttributes.requestedAt`.
    var requestedAt: Date? { get }
    var content: FlowActivityController.Content { get }

    func update(_ content: FlowActivityController.Content) async
    func end(_ content: FlowActivityController.Content?, dismissalPolicy: ActivityUIDismissalPolicy) async
}

nonisolated extension Activity: FlowActivityHandle where Attributes == FlowActivityAttributes {
    var requestedAt: Date? {
        attributes.requestedAt
    }
}

nonisolated extension FlowActivityHandle {
    /// An activity that didn't record when it was requested counts as the
    /// oldest there is: it may be any age up to the system's limit.
    func age(asOf now: Date) -> TimeInterval {
        now.timeIntervalSince(requestedAt ?? .distantPast)
    }
}

nonisolated extension ActivityState {
    /// Whether an activity in this state still shows what it is sent. An ended
    /// one is still on the Lock Screen — after the eight-hour limit, for up to
    /// four hours — but "won't update its content anymore".
    var takesUpdates: Bool {
        switch self {
        case .ended, .dismissed: false
        default: true
        }
    }
}
