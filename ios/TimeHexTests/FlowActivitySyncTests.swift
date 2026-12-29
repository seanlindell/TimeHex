//
//  FlowActivitySyncTests.swift
//  TimeHexTests
//

import ActivityKit
import Foundation
import Testing
@testable import TimeHex

/// What `FlowActivityController.sync` does with the activities it finds, run
/// against stand-ins because ActivityKit starts nothing in a test host.
///
/// The ended and the old cases are the ones that matter: iOS ends an activity
/// eight hours after it was requested and leaves its card on the Lock Screen,
/// and a sync that went on updating that card left it showing the same thing
/// until someone swiped it away.
@Suite("Live activity sync")
struct FlowActivitySyncTests {
    private let now = Date(timeIntervalSince1970: 1_770_040_000)

    private let flow = TrackingSnapshot.Flow(
        bucketId: 1,
        bucketName: "Deep Work",
        colorHex: "#22c55e",
        description: nil,
        startedAt: Date(timeIntervalSince1970: 1_770_010_000)
    )

    /// The same flow after `flow/replace` moved it to another bucket.
    private var switched: TrackingSnapshot.Flow {
        var switched = flow
        switched.bucketId = 2
        switched.bucketName = "Reading"
        return switched
    }

    /// A stand-in requested `age` ago — an hour by default, young enough to
    /// be left alone.
    private func activity(_ state: ActivityState, age: TimeInterval? = 60 * 60) -> StubActivity {
        StubActivity(state, showing: flow, requestedAt: age.map { now.addingTimeInterval(-$0) })
    }

    /// Runs a sync and returns what it asked to start.
    @discardableResult
    private func sync(
        _ showing: [StubActivity],
        with flow: TrackingSnapshot.Flow?,
        canStart: Bool = true,
        isPushed: Bool = false
    ) async -> [FlowActivityAttributes.ContentState] {
        var started: [FlowActivityAttributes.ContentState] = []
        let steps = FlowActivityController.plan(showing, with: flow, isPushed: isPushed, asOf: now) { content in
            guard canStart else { return false }
            // Its token has yet to reach the server, whatever the last one's did.
            #expect(content.staleDate == now.addingTimeInterval(FlowActivityController.staleTolerance))
            started.append(content.state)
            return true
        }
        await steps.run()
        return started
    }

    @Test("A showing activity is updated in place, with its stale date pushed out")
    func showingActivityIsUpdated() async {
        let activity = activity(.active)

        let started = await sync([activity], with: switched)

        #expect(activity.content.state == .init(switched))
        #expect(activity.content.staleDate == now.addingTimeInterval(FlowActivityController.staleTolerance))
        #expect(!activity.isDismissed)
        #expect(started.isEmpty)
    }

    @Test("An activity the server pushes to is current for as long as the server says")
    func pushedActivityIsStaleLater() async {
        let activity = activity(.active)

        await sync([activity], with: switched, isPushed: true)

        #expect(activity.content.staleDate == now.addingTimeInterval(FlowActivityController.pushedStaleTolerance))
    }

    @Test("An activity that replaces a pushed one starts with the shorter stale date")
    func renewalOfAPushedActivity() async {
        let old = activity(.active, age: FlowActivityController.renewalAge)

        let started = await sync([old], with: switched, isPushed: true)

        #expect(started == [.init(switched)])
    }

    @Test("A stale activity still takes an update")
    func staleActivityIsUpdated() async {
        let activity = activity(.stale)

        let started = await sync([activity], with: switched)

        #expect(activity.content.state == .init(switched))
        #expect(!activity.isDismissed)
        #expect(started.isEmpty)
    }

    @Test("An activity past the renewal age is replaced before the system ends it")
    func oldActivityIsRenewed() async {
        let old = activity(.active, age: FlowActivityController.renewalAge)

        let started = await sync([old], with: switched)

        #expect(started == [.init(switched)])
        #expect(old.isDismissed)
    }

    /// A background run may not start an activity; the one showing has to go
    /// on being the one that is updated.
    @Test("An activity past the renewal age is updated in place when nothing can replace it")
    func oldActivityIsUpdatedWhenItCannotBeRenewed() async {
        let old = activity(.active, age: FlowActivityController.renewalAge)

        await sync([old], with: switched, canStart: false)

        #expect(old.content.state == .init(switched))
        #expect(!old.isDismissed)
    }

    /// An activity started by a build that didn't record the date may be any
    /// age, up to the limit.
    @Test("An activity with no request date counts as due for renewal")
    func activityWithoutARequestDateIsRenewed() async {
        let unknown = activity(.active, age: nil)

        let started = await sync([unknown], with: flow)

        #expect(started == [.init(flow)])
        #expect(unknown.isDismissed)
    }

    @Test("Renewal comes well inside the system's eight hours")
    func renewalAgeLeavesRoom() {
        #expect(FlowActivityController.renewalAge <= 6 * 60 * 60)
        #expect(FlowActivityController.renewalAge >= FlowActivityController.staleTolerance)
    }

    @Test("An activity the system ended is replaced by a new one")
    func endedActivityIsReplaced() async {
        let ended = activity(.ended)

        let started = await sync([ended], with: switched)

        #expect(started == [.init(switched)])
        #expect(ended.isDismissed)
    }

    /// Opening the app on a long flow nobody touched: the card looks right,
    /// but it has stopped listening, so it is replaced all the same.
    @Test("An ended activity is replaced even when the flow hasn't changed")
    func endedActivityIsReplacedForTheSameFlow() async {
        let ended = activity(.ended)

        let started = await sync([ended], with: flow)

        #expect(started == [.init(flow)])
        #expect(ended.isDismissed)
    }

    /// A background run may not start an activity, and an empty Lock Screen
    /// says less than a card that is still right.
    @Test("An ended card that still describes the flow stays when nothing can replace it")
    func endedCardStaysWhileItIsRight() async {
        let ended = activity(.ended)

        await sync([ended], with: flow, canStart: false)

        #expect(!ended.isDismissed)
    }

    @Test("An ended card that no longer describes the flow goes, replaced or not")
    func endedCardGoesOnceItIsWrong() async {
        let ended = activity(.ended)

        await sync([ended], with: switched, canStart: false)

        #expect(ended.isDismissed)
    }

    /// Listed first on purpose: the update has to reach the activity that
    /// takes one, wherever ActivityKit lists it.
    @Test("An ended card beside a showing activity is dismissed, and the showing one updated")
    func endedCardBesideAShowingActivity() async {
        let ended = activity(.ended)
        let showing = activity(.active)

        let started = await sync([ended, showing], with: switched)

        #expect(showing.content.state == .init(switched))
        #expect(!showing.isDismissed)
        #expect(ended.isDismissed)
        #expect(started.isEmpty)
    }

    /// A sync can follow a renewal before the old activity has gone: it finds
    /// it on its way out beside the one just started.
    @Test("Of two showing activities the younger is kept, and nothing more is started")
    func youngerActivityIsKept() async {
        let old = activity(.active, age: FlowActivityController.renewalAge)
        let young = activity(.active, age: 5)

        let started = await sync([old, young], with: switched)

        #expect(young.content.state == .init(switched))
        #expect(!young.isDismissed)
        #expect(old.isDismissed)
        #expect(started.isEmpty)
    }

    @Test("A second showing activity is dismissed")
    func duplicateIsDismissed() async {
        let first = activity(.active)
        let second = activity(.active)

        await sync([first, second], with: flow)

        #expect(!first.isDismissed)
        #expect(second.isDismissed)
    }

    @Test("A stopped flow takes every card down, ended ones included")
    func stoppedFlowDismissesEverything() async {
        let ended = activity(.ended)
        let showing = activity(.active)

        let started = await sync([ended, showing], with: nil)

        #expect(ended.isDismissed)
        #expect(showing.isDismissed)
        #expect(started.isEmpty)
    }

    @Test("With nothing showing, a running flow starts an activity")
    func runningFlowStartsAnActivity() async {
        let started = await sync([], with: flow)

        #expect(started == [.init(flow)])
    }
}

/// An activity as `FlowActivityController` sees one. Like ActivityKit's, it
/// ignores an update once it has ended.
private final class StubActivity: FlowActivityHandle {
    private(set) var activityState: ActivityState
    private(set) var content: FlowActivityController.Content
    let requestedAt: Date?

    var isDismissed: Bool {
        activityState == .dismissed
    }

    init(_ state: ActivityState, showing flow: TrackingSnapshot.Flow, requestedAt: Date?) {
        activityState = state
        content = ActivityContent(state: .init(flow), staleDate: nil)
        self.requestedAt = requestedAt
    }

    func update(_ content: FlowActivityController.Content) async {
        guard activityState.takesUpdates else { return }
        self.content = content
    }

    func end(_: FlowActivityController.Content?, dismissalPolicy _: ActivityUIDismissalPolicy) async {
        activityState = .dismissed
    }
}
