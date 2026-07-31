//
//  TrackingTimelineProvider.swift
//  TimeHexWidgets
//

import SwiftUI
import WidgetKit

/// One timeline entry: everything both widgets draw, plus how much to trust it.
nonisolated struct TrackingEntry: TimelineEntry {
    let date: Date
    let snapshot: TrackingSnapshot
    /// No device token in the shared keychain — the widget's only useful move is
    /// to say "open TimeHex".
    let isSignedOut: Bool
    /// The network read failed and this is the App Group's copy.
    let isFromCache: Bool

    static func placeholder(_ date: Date = Date()) -> TrackingEntry {
        TrackingEntry(date: date, snapshot: .preview, isSignedOut: false, isFromCache: false)
    }
}

/// Feeds both Home Screen widgets.
///
/// Every reload tries the network first and falls back to the App Group's
/// snapshot, so a widget is never blank because the phone happened to be in a
/// tunnel — it shows the last known reading, marked as such. How often reloads
/// are asked for lives in `WidgetRefreshPolicy`.
nonisolated struct TrackingTimelineProvider: TimelineProvider {
    func placeholder(in _: Context) -> TrackingEntry {
        .placeholder()
    }

    func getSnapshot(in context: Context, completion: @escaping (TrackingEntry) -> Void) {
        // The gallery preview must never show one account's data or an error,
        // and must render instantly.
        guard !context.isPreview else {
            completion(.placeholder())
            return
        }
        Task { await completion(entry()) }
    }

    func getTimeline(in _: Context, completion: @escaping (Timeline<TrackingEntry>) -> Void) {
        Task {
            let entry = await entry()
            let next = WidgetRefreshPolicy.nextReload(
                after: entry.date,
                isSignedOut: entry.isSignedOut,
                isRunning: entry.snapshot.flow != nil
            )
            // One entry, not a series: everything that changes with time here
            // (the elapsed seconds) is drawn by the system, so extra entries
            // would only spend reloads to redraw identical content.
            completion(Timeline(entries: [entry], policy: .after(next)))
        }
    }

    private func entry(now: Date = Date()) async -> TrackingEntry {
        let store = TrackingSnapshotStore()

        guard let client = SharedAPIClient.make() else {
            return TrackingEntry(date: now, snapshot: .empty, isSignedOut: true, isFromCache: false)
        }

        if let fresh = try? await TrackingSnapshotLoader(client: client).fetch(capturedAt: now) {
            // Written back so the *next* reload has something to fall back to,
            // and so the app's own launch doesn't have to be what fills the
            // cache on a phone that lives on the Home Screen.
            store.save(fresh)
            return TrackingEntry(date: now, snapshot: fresh, isSignedOut: false, isFromCache: false)
        }

        return TrackingEntry(
            date: now,
            snapshot: store.load() ?? .empty,
            isSignedOut: false,
            isFromCache: true
        )
    }
}
