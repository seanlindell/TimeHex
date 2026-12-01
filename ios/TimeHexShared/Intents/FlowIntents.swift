//
//  FlowIntents.swift
//  TimeHex
//

import AppIntents
import Foundation

// The flow actions TimeHex exposes to the rest of the system.
//
// This file is compiled into the app **and** the widget extension, which is
// Apple's guidance for interactive widgets: the extension needs the type to put
// in `Button(intent:)`, the app needs it to run. Duplicating an `AppEntity`
// that way does *not* work — see `BucketEntity`, which is app-only — so the
// intents here take primitives.
//
// All of them are `LiveActivityIntent`, which is what makes them run **in the
// app's process** even when they were tapped in a widget. That matters because
// only an app may start a Live Activity: an intent running in the widget
// extension could stop a flow but would leave the Dynamic Island showing it
// forever.

// MARK: - Start

/// The widgets' quick-start button: `StartFlowIntent` with its bucket spelled
/// out rather than referenced as an entity.
///
/// A widget button serializes its intent and hands it to the system, which
/// resolves an `AppEntity` parameter back through the registry before running
/// it. An entity type compiled into two bundles isn't in that registry under
/// either name, so the tap does nothing at all — the id and name here are
/// primitives, which serialize literally and need no lookup.
///
/// Hidden from Shortcuts: `StartFlowIntent` is the one people should build
/// shortcuts from, and two near-identical "Start Flow" actions in the picker
/// would be a worse list for no benefit.
nonisolated struct QuickStartFlowIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Quick Start Flow"
    static let description = IntentDescription("Starts tracking a specific bucket from a widget.")

    static let openAppWhenRun = false
    static let isDiscoverable = false

    @Parameter(title: "Bucket ID")
    var bucketId: Int
    /// Carried so the confirmation can name the bucket without another request.
    @Parameter(title: "Bucket")
    var bucketName: String

    init() {}

    init(bucket: TrackingSnapshot.QuickStartBucket) {
        bucketId = bucket.id
        bucketName = bucket.name
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await FlowIntentSupport.start(bucketId: bucketId, bucketName: bucketName)
    }
}

// MARK: - Stop

nonisolated struct StopFlowIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Stop Flow"
    static let description = IntentDescription(
        "Stops the running flow and saves it as a completed entry.",
        categoryName: "Tracking"
    )

    static let openAppWhenRun = false

    /// The start (epoch seconds) of the timer a widget or Live Activity was
    /// showing when its Stop was tapped. Nil from Siri and Shortcuts, which
    /// mean whatever is running.
    @Parameter(title: "Expected Start")
    var expectedStartTime: Int?

    init() {}

    init(expectedStartTime: Int) {
        self.expectedStartTime = expectedStartTime
    }

    /// The Stop a widget or Live Activity shows for the timer it is drawing,
    /// started at `startedAt`. Both controls build their intent here, so a
    /// tap stops that timer and never one that has replaced it.
    init(displaying startedAt: Date) {
        self.init(expectedStartTime: Epoch.seconds(from: startedAt))
    }

    /// The Stop for a Home Screen widget drawing `flow`.
    init(displaying flow: TrackingSnapshot.Flow) {
        self.init(displaying: flow.startedAt)
    }

    /// The Stop for a Live Activity drawing `state`. The timer's start, never
    /// the activity's own `requestedAt`: one activity outlives many timers.
    init(displaying state: FlowActivityAttributes.ContentState) {
        self.init(displaying: state.startedAt)
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let dialog = try await Self.stop(client: FlowIntentSupport.client(), expectedStartTime: expectedStartTime)
        return .result(dialog: IntentDialog(stringLiteral: dialog))
    }

    /// The body of `perform`, with its collaborators passed in so it can be
    /// tested. Returns what Siri or the control says.
    static func stop(
        client: APIClient,
        expectedStartTime: Int?,
        snapshots: TrackingSnapshotStore = TrackingSnapshotStore()
    ) async throws -> String {
        // Checked first so "stop" on an already-stopped flow reports the truth
        // instead of `flow/stop`'s developer-facing failure message.
        let flow = try await client.currentFlow()
        guard flow.isRunning else {
            await TrackingSync.refresh(client: client, store: snapshots)
            return "Nothing is running."
        }
        if let expectedStartTime, flow.startSeconds != expectedStartTime {
            await TrackingSync.refresh(client: client, store: snapshots)
            return "That timer was already stopped or switched, so nothing was stopped."
        }

        // The start goes with the stop, so a timer switched in the moment
        // between the read and the stop is refused, not stopped unseen.
        let result = try await client.stopFlow(expectedStartTime: expectedStartTime ?? flow.startSeconds)
        if !result.success {
            // Bring the widgets and the activity up to date before saying so.
            await TrackingSync.refresh(client: client, store: snapshots)
        }
        try FlowIntentSupport.check(result)
        await TrackingSync.refresh(client: client, store: snapshots)

        let elapsed = flow.elapsed().map { DurationFormatter.compact(seconds: $0) }
        let bucket = flow.timeBucketName ?? "your flow"
        return elapsed.map { "Stopped \(bucket) after \($0)." } ?? "Stopped \(bucket)."
    }
}

// MARK: - Refresh

/// Re-reads the account and brings the Live Activity and the widgets up to
/// date: the manual counterpart to the background poll, for a shortcut, an
/// automation, or the refresh button on the activity itself.
///
/// Being a `LiveActivityIntent` makes it more than the poll can be. The system
/// grants an intent the user set off the right to *start* an activity, so a
/// flow started on the web reaches the island from here without opening the
/// app — which a background run is refused (see `FlowRefreshTask`).
nonisolated struct RefreshFlowIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Refresh Flow"
    static let description = IntentDescription(
        """
        Checks the server for the running flow and updates the Live Activity and \
        the widgets to match. Use it in a shortcut or an automation to keep the \
        Dynamic Island current without opening TimeHex.
        """,
        categoryName: "Tracking"
    )

    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let client = try FlowIntentSupport.client()
        let dialog = try await FlowIntentSupport.refresh(client: client)
        return .result(dialog: IntentDialog(dialog))
    }
}

// MARK: - Shared plumbing

/// The two things every flow intent has to do the same way: get a client, and
/// turn a domain failure into something Siri can say out loud.
nonisolated enum FlowIntentSupport {
    /// The body both start intents share.
    static func start(bucketId: Int, bucketName: String) async throws -> some IntentResult & ProvidesDialog {
        let client = try client()
        try await check(client.startFlow(bucketId: bucketId))

        BucketRecents().record(bucketId)
        await TrackingSync.refresh(client: client)

        return .result(dialog: "Tracking \(bucketName).")
    }

    /// The body of `RefreshFlowIntent`: the flow first and on its own, then
    /// the rest of the snapshot as best effort.
    ///
    /// The flow is what the Live Activity draws, and the person who tapped
    /// Refresh wants the island right even when the goals request behind the
    /// widgets happens to fail. So it is read and published before anything
    /// else is asked for, and it is the one read whose failure is reported
    /// rather than swallowed — `TrackingSync.refresh` then re-reads it along
    /// with the goals and buckets for the widgets, a second cheap GET rather
    /// than a second loader.
    static func refresh(
        client: APIClient,
        store: TrackingSnapshotStore = TrackingSnapshotStore()
    ) async throws -> LocalizedStringResource {
        let flow: CurrentFlow
        do {
            flow = try await client.currentFlow()
        } catch let error as APIError {
            throw IntentFailure(message: error.userMessage)
        }
        await TrackingSync.publish(flow: TrackingSnapshot.Flow(flow), store: store)
        await TrackingSync.refresh(client: client, store: store)

        guard flow.isRunning else {
            return dialog(bucket: nil, elapsed: nil)
        }
        return dialog(bucket: flow.timeBucketName ?? "an unnamed bucket", elapsed: flow.elapsed())
    }

    /// What an intent says about the flow it just read, shared so every action
    /// that reports one reports it the same way.
    static func dialog(bucket: String?, elapsed: TimeInterval?) -> LocalizedStringResource {
        guard let bucket else {
            return "Nothing is running."
        }
        guard let elapsed else {
            return "You're tracking \(bucket)."
        }
        return "You've been tracking \(bucket) for \(DurationFormatter.compact(seconds: elapsed))."
    }

    static func client() throws -> APIClient {
        guard let client = SharedAPIClient.make() else {
            throw needsSignIn
        }
        return client
    }

    /// `ActionResult.Message` is developer-facing on most endpoints, but it is
    /// the only detail the API gives about *why* an action was refused, so it is
    /// preferred over a generic apology when the server sent one.
    static func check(_ result: ActionResult<some Decodable>) throws {
        guard !result.success else { return }

        throw IntentFailure(
            message: result.message.isEmpty ? "TimeHex couldn't complete that." : result.message
        )
    }

    /// Not `openAppWhenRun`: an intent that silently launches the app to a
    /// sign-in screen is worse than one that says what's wrong.
    private static var needsSignIn: IntentFailure {
        IntentFailure(message: "Open TimeHex and sign in first.")
    }
}

/// A failure with copy worth showing, since `AppIntentError` has no case for
/// "the server said no, and here's why".
nonisolated struct IntentFailure: Error, CustomLocalizedStringResourceConvertible {
    let message: String

    var localizedStringResource: LocalizedStringResource {
        "\(message)"
    }
}
