//
//  SiriFlowIntents.swift
//  TimeHex
//

import AppIntents
import Foundation

// The two intents built for Siri and the Shortcuts editor rather than for a
// widget button, and the reason they live in the app target alone.
//
// `StartFlowIntent` takes a `BucketEntity` and `TagEntity`s, and an `AppEntity` must be defined
// in **exactly one** bundle of the app. Compiling this file into the widget
// extension as well — which is the right thing to do for the intents in
// `TimeHexShared` — registers a second `BucketEntity` under the extension's
// module, and the identifier lookup then fails in *both* processes:
//
//     Failed to build EntityIdentifier.
//     BucketEntity is not a registered AppEntity identifier
//
// which surfaces to the user as "the action could not run because an internal
// error occurred", with the bucket they picked visibly filled in. The widgets
// use `QuickStartFlowIntent` (a bucket id and a name, no entity) instead.

// MARK: - Start

struct StartFlowIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Start Flow"
    static let description = IntentDescription(
        """
        Starts tracking time in a bucket. If a flow is already running, TimeHex \
        banks it as a completed entry first and starts the new one — the elapsed \
        time is kept, not discarded. The description and the tags are optional.
        """,
        categoryName: "Tracking"
    )

    /// The action should be over before the phone is unlocked; there is nothing
    /// to look at in the app afterwards.
    static let openAppWhenRun = false

    @Parameter(title: "Bucket", description: "The bucket to track time against.")
    var bucket: BucketEntity

    /// Optional, like `tags`, so Siri and a shortcut that leaves them empty
    /// never stop to ask for them.
    @Parameter(
        title: "Description",
        description: "What you're working on. Leave it empty to start without one.",
        inputOptions: String.IntentInputOptions(capitalizationType: .sentences)
    )
    var flowDescription: String?

    @Parameter(title: "Tags", description: "The tags to put on the flow. Leave it empty to start without any.")
    var tags: [TagEntity]?

    /// The two optional parameters sit under the action's disclosure arrow, so
    /// the sentence still reads as the one thing the action needs.
    static var parameterSummary: some ParameterSummary {
        Summary("Start a \(\.$bucket) flow") {
            \.$flowDescription
            \.$tags
        }
    }

    init() {}

    init(bucket: BucketEntity) {
        self.bucket = bucket
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await FlowIntentSupport.start(
            bucketId: bucket.id,
            bucketName: bucket.name,
            description: flowDescription,
            tagIds: (tags ?? []).map(\.id)
        )
    }
}

// MARK: - Read

/// A `LiveActivityIntent` although it changes nothing on the server: a read is
/// the cheapest possible moment to reconcile the island and the widgets with
/// what it just learned, and only that conformance lets it start an activity
/// for a flow that began on the web.
nonisolated struct CurrentFlowIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Get Current Flow"
    static let description = IntentDescription(
        """
        Returns the name of the bucket currently being tracked, or an empty text \
        when nothing is running — so a shortcut can branch on "is it empty?". \
        Also brings the Live Activity and the widgets up to date.
        """,
        categoryName: "Tracking"
    )

    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let client = try FlowIntentSupport.client()
        let claim = TrackingSnapshotStore().claim()
        let flow = try await FlowIntentSupport.speakable { try await client.currentFlow() }
        await TrackingSync.publish(flow: TrackingSnapshot.Flow(flow), claim: claim)

        guard flow.isRunning else {
            return .result(value: "", dialog: IntentDialog(FlowIntentSupport.dialog(bucket: nil, elapsed: nil)))
        }

        let bucket = flow.timeBucketName ?? "an unnamed bucket"
        return .result(
            value: bucket,
            dialog: IntentDialog(FlowIntentSupport.dialog(bucket: bucket, elapsed: flow.elapsed()))
        )
    }
}
