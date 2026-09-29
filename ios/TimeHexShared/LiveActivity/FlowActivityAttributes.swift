//
//  FlowActivityAttributes.swift
//  TimeHex
//

import ActivityKit
import Foundation

/// The running flow, as the Dynamic Island and Lock Screen see it.
///
/// **Nothing about the flow is a static attribute.** It would be natural to
/// pin the bucket here, but `flow/replace` can move a running flow to another
/// bucket and `flow/split` can move its start time, both without ending the
/// session — so everything the activity draws has to be updatable, and belongs
/// in `ContentState`.
///
/// `startedAt` is the load-bearing field: the elapsed time is rendered with
/// SwiftUI's `Text(timerInterval:)`, which counts on its own from that date.
/// A ticking Live Activity therefore needs **zero** updates — the app only
/// pushes one when the flow itself changes.
nonisolated struct FlowActivityAttributes: ActivityAttributes {
    nonisolated struct ContentState: Codable, Hashable, Sendable {
        var bucketName: String
        /// Free-form CSS hex from the API, so it can be missing or invalid; the
        /// views run it through `Color.bucket(_:)` for a readable fallback.
        var bucketColorHex: String?
        var flowDescription: String?
        var startedAt: Date
    }

    /// When the activity was requested, which is the moment iOS counts its
    /// eight hours from. It is about the activity rather than the flow — one
    /// activity carries on through every switch of bucket, so it can be far
    /// older than the timer it shows — and ActivityKit offers no such date
    /// itself. Nil on an activity started by a build that didn't record it.
    var requestedAt: Date?
}

extension FlowActivityAttributes.ContentState {
    /// Built from the snapshot's flow rather than `CurrentFlow` so the Live
    /// Activity, the widgets, and the cache can't disagree about what "running"
    /// means — `TrackingSnapshot.Flow` is where that normalization happens.
    nonisolated init(_ flow: TrackingSnapshot.Flow) {
        self.init(
            bucketName: flow.bucketName,
            bucketColorHex: flow.colorHex,
            flowDescription: flow.description,
            startedAt: flow.startedAt
        )
    }
}
