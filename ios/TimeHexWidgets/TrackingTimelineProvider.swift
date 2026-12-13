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
        // Before the read, so a sign-out (or another account's sign-in) while
        // it is in flight can't have this write the old account's data back.
        let claim = store.claim()
        let signedOut = TrackingEntry(date: now, snapshot: .empty, isSignedOut: true, isFromCache: false)

        guard let client = SharedAPIClient.make() else {
            return signedOut
        }

        do {
            let fresh = try await TrackingSnapshotLoader(client: client).fetch(capturedAt: now)
            // Written back so the *next* reload has something to fall back to,
            // and so the app's own launch doesn't have to be what fills the
            // cache on a phone that lives on the Home Screen.
            guard store.save(fresh, claim: claim) else {
                // The sign-in changed while this was loading: what came back
                // belongs to an account that is no longer on this phone.
                return afterSignInChanged(now: now, store: store)
            }
            return TrackingEntry(date: now, snapshot: fresh, isSignedOut: false, isFromCache: false)
        } catch APIError.unauthorized {
            // The token was revoked. Say so, on the signed-out cadence, rather
            // than drawing the last reading as merely offline — a running
            // flow would count up from it forever. The extension leaves the
            // Live Activity to the app and its background poll.
            guard await TrackingSync.credentialRejected(store: store, claim: claim, fromWidgetTimeline: true) else {
                // Rejected for a sign-in that has since been replaced.
                return afterSignInChanged(now: now, store: store)
            }
            return signedOut
        } catch {
            guard store.isCurrent(claim) else { return afterSignInChanged(now: now, store: store) }
            return cached(now: now, store: store)
        }
    }

    /// What to draw when the sign-in changed during the read: signed out if
    /// nobody is signed in now, otherwise whatever the new sign-in has cached.
    private func afterSignInChanged(now: Date, store: TrackingSnapshotStore) -> TrackingEntry {
        guard SharedAPIClient.make() != nil else {
            return TrackingEntry(date: now, snapshot: .empty, isSignedOut: true, isFromCache: false)
        }
        return cached(now: now, store: store)
    }

    private func cached(now: Date, store: TrackingSnapshotStore) -> TrackingEntry {
        TrackingEntry(
            date: now,
            snapshot: store.load() ?? .empty,
            isSignedOut: false,
            isFromCache: true
        )
    }
}
