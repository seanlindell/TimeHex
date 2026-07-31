//
//  SiriFlowIntents.swift
//  TimeHex
//

import AppIntents
import Foundation

// The two intents built for Siri and the Shortcuts editor rather than for a
// widget button, and the reason they live in the app target alone.
//
// `StartFlowIntent` takes a `BucketEntity`, and an `AppEntity` must be defined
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
        time is kept, not discarded.
        """,
        categoryName: "Tracking"
    )

    /// The action should be over before the phone is unlocked; there is nothing
    /// to look at in the app afterwards.
    static let openAppWhenRun = false

    @Parameter(title: "Bucket", description: "The bucket to track time against.")
    var bucket: BucketEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Start a \(\.$bucket) flow")
    }

    init() {}

    init(bucket: BucketEntity) {
        self.bucket = bucket
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await FlowIntentSupport.start(bucketId: bucket.id, bucketName: bucket.name)
    }
}

// MARK: - Read

nonisolated struct CurrentFlowIntent: AppIntent {
    static let title: LocalizedStringResource = "Get Current Flow"
    static let description = IntentDescription(
        """
        Returns the name of the bucket currently being tracked, or an empty text \
        when nothing is running — so a shortcut can branch on "is it empty?".
        """,
        categoryName: "Tracking"
    )

    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let client = try FlowIntentSupport.client()
        let flow = try await client.currentFlow()

        guard flow.isRunning else {
            return .result(value: "", dialog: "Nothing is running.")
        }

        let bucket = flow.timeBucketName ?? "an unnamed bucket"
        guard let elapsed = flow.elapsed() else {
            return .result(value: bucket, dialog: "You're tracking \(bucket).")
        }
        return .result(
            value: bucket,
            dialog: "You've been tracking \(bucket) for \(DurationFormatter.compact(seconds: elapsed))."
        )
    }
}
