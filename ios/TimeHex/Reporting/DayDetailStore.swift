//
//  DayDetailStore.swift
//  TimeHex
//

import Foundation
import Observation

/// State for one day's detail screen.
///
/// Two requests, because `composite/day` returns entries in the reporting shape
/// — snake_case, and without tags — while the list the user reads wants the
/// full `EntryView`. So the composite supplies the goal statuses, the day
/// percentage, and the bucket totals behind the bucket bars, and `entry/summary`
/// supplies the entries themselves.
///
/// The day is identified by its `yyyy-MM-dd` key in the **account** timezone,
/// which is the only thing the server's day-scoped endpoints understand. A
/// store instance is per-day: navigating to another date creates another one.
@MainActor
@Observable
final class DayDetailStore {
    /// `yyyy-MM-dd` in the account timezone.
    let dayKey: String

    private(set) var composite: DayComposite = .empty
    private(set) var entries: [Entry] = []
    private(set) var hasLoaded = false
    private(set) var loadError: APIError?

    private let client: APIClient
    private let connectivity: any ConnectivityReporting

    init(dayKey: String, client: APIClient, connectivity: any ConnectivityReporting) {
        self.dayKey = dayKey
        self.client = client
        self.connectivity = connectivity
    }

    var isOffline: Bool {
        !connectivity.isOnline || loadError?.isOffline == true
    }

    /// True once the day is known to hold nothing at all — no entries and no
    /// goals. Distinct from "not loaded yet", which shows a spinner instead.
    var isEmpty: Bool {
        hasLoaded && entries.isEmpty && composite.goalStatuses.isEmpty
    }

    func load() async {
        do {
            async let compositeRequest = client.dayComposite(day: dayKey)
            async let entriesRequest = client.entries(onDay: dayKey)

            let (loadedComposite, loadedEntries) = try await (compositeRequest, entriesRequest)

            // `composite/day` answers an unparseable date with a bare `null` and
            // HTTP 200. That can only mean a malformed key, so treat it as an
            // empty day rather than an error the user can act on.
            composite = loadedComposite ?? .empty
            entries = loadedEntries

            loadError = nil
            hasLoaded = true
        } catch is CancellationError {
            // Cancelled by the view (navigation, a released pull-to-refresh),
            // not failed: no error banner for it.
        } catch let error as APIError {
            loadError = error
        } catch {
            loadError = .transport(code: .unknown)
        }
    }
}
