//
//  HistoryStore.swift
//  TimeHex
//

import Foundation
import Observation

/// State for the History tab: a month of day records, plus the optional hourly
/// heatmap for the same month.
///
/// `record/days` is expensive — the server recomputes and caches a day record
/// per day in the range — so a month is fetched once and kept until the user
/// moves to a different month. The heatmap is a second, separate request that
/// only runs when the user opens that section, mirroring how the web defers it.
@MainActor
@Observable
final class HistoryStore {
    /// Any day inside the month being shown, in the account timezone.
    private(set) var month: Date
    /// Records keyed by `yyyy-MM-dd`, covering the whole displayed grid — which
    /// includes the neighbouring months' leading and trailing days.
    private(set) var records: [String: DayRecord] = [:]
    private(set) var heatmap: HourlyHeatmap?

    private(set) var heatmapFailed = false
    private(set) var isLoading = false
    private(set) var isLoadingHeatmap = false
    private(set) var hasLoaded = false
    private(set) var loadError: APIError?

    private let client: APIClient
    private let connectivity: any ConnectivityReporting
    private var timeZone: TimeZone

    /// Guards against an out-of-order response overwriting a newer month: fast
    /// taps on the month arrows can leave two requests in flight.
    private var loadGeneration = 0
    private var heatmapGeneration = 0
    private var requestedTrackingRevision: Int?
    private var loadedTrackingRevision: Int?
    /// The month `records` were loaded for; a month change the tab left before
    /// it loaded (or that failed offline) doesn't match.
    private var loadedMonth: Date?

    init(
        client: APIClient,
        connectivity: any ConnectivityReporting,
        timeZone: TimeZone,
        now: Date = Date()
    ) {
        self.client = client
        self.connectivity = connectivity
        self.timeZone = timeZone
        month = DayBoundary(timeZone: timeZone).startOfMonth(for: now)
    }

    var isOffline: Bool {
        !connectivity.isOnline || loadError?.isOffline == true
    }

    var dayBoundary: DayBoundary {
        DayBoundary(timeZone: timeZone)
    }

    /// The whole Sunday-first grid for the displayed month, neighbouring days
    /// included.
    var gridDays: [Date] {
        dayBoundary.monthGridDays(containing: month)
    }

    func record(for day: Date) -> DayRecord? {
        records[dayBoundary.dayKey(for: day)]
    }

    /// Mean completion across the days *of this month* that have a percentage,
    /// matching the average the web calendar prints above the grid. Nil until
    /// the month itself has loaded: the last month's grid holds a few of its
    /// days, which alone would make a misleading average.
    var averagePercentage: Double? {
        guard loadedMonth == month else { return nil }
        let values = gridDays
            .filter { dayBoundary.isSameMonth($0, month) }
            .compactMap { record(for: $0)?.totalPercentage }

        guard !values.isEmpty else { return nil }
        return values.reduce(0, +) / Double(values.count)
    }

    // MARK: - Navigation

    func showMonth(offsetBy months: Int) async {
        month = dayBoundary.month(containing: month, shiftedBy: months)
        // The heatmap belongs to the month that was open; drop it rather than
        // showing last month's data under this month's header.
        invalidateHeatmap()
        await load()
    }

    /// Points the store at a new timezone — the account's can change under it,
    /// and every key in `records` is timezone-relative.
    func updateTimeZone(_ timeZone: TimeZone) async {
        guard timeZone != self.timeZone else { return }
        let selected = dayBoundary.dayKey(for: month)
        self.timeZone = timeZone
        month = dayBoundary.date(fromKey: selected) ?? dayBoundary.startOfMonth(for: month)
        records = [:]
        // The grid is empty now: if this load is cancelled, the next visit must load it.
        loadedMonth = nil
        invalidateHeatmap()
        await load()
    }

    // MARK: - Loading

    /// A foreground, reconnect or catalog write can invalidate the grid
    /// independently of Track. A hidden tab waits for its next visit.
    func refreshIfVisible(trackingRevision: Int?) async {
        requestedTrackingRevision = nil
        loadedTrackingRevision = nil
        guard let trackingRevision else { return }
        await loadIfNeeded(trackingRevision: trackingRevision)
    }

    /// Several edits can happen between visits. Refresh the whole grid once,
    /// since an edited or overnight entry can affect more than today's cell.
    func loadIfNeeded(trackingRevision: Int, timeZone: TimeZone? = nil) async {
        requestedTrackingRevision = trackingRevision
        if let timeZone, timeZone != self.timeZone {
            await updateTimeZone(timeZone)
        } else if !hasLoaded || loadedMonth != month {
            await load()
        } else if trackingRevision != loadedTrackingRevision {
            await reload()
        }
    }

    func load() async {
        let loadingMonth = month
        let days = gridDays
        guard let first = days.first, let last = days.last else { return }

        loadGeneration += 1
        let generation = loadGeneration

        let start = dayBoundary.dayKey(for: first)
        let end = dayBoundary.dayKey(for: last)

        isLoading = true
        defer {
            if generation == loadGeneration {
                isLoading = false
            }
        }

        do {
            let loaded = try await client.dayRecords(from: start, to: end)
            guard generation == loadGeneration else { return }

            // The response counts civil labels, including skipped local dates.
            let labels = DayBoundary(timeZone: .gmt)
            records = [:]
            for (offset, record) in loaded.enumerated() {
                guard let key = labels.key(start, shiftedBy: offset), key <= end else { break }
                records[key] = record
            }

            loadError = nil
            hasLoaded = true
            loadedMonth = loadingMonth
            loadedTrackingRevision = requestedTrackingRevision
        } catch is CancellationError {
            // Cancelled by the view (navigation, a released pull-to-refresh),
            // not failed: no error banner for it.
        } catch let error as APIError {
            guard generation == loadGeneration else { return }
            // Deliberately keeps `records`: a failed refresh leaves the last
            // good month on screen rather than emptying the grid.
            loadError = error
        } catch {
            guard generation == loadGeneration else { return }
            loadError = .transport(code: .unknown)
        }
    }

    /// Re-reads the month after something *outside* this tab changed the data
    /// underneath it — a goal override rewrites a day's percentage, and a
    /// permanently deleted bucket takes its entries out of every day it
    /// appeared in.
    ///
    /// Unlike `load()` this also refreshes the heatmap, which `loadHeatmap()`
    /// otherwise refuses to refetch once it has a value: the section's task is
    /// keyed on the month, so clearing the cache alone would leave an open
    /// heatmap section empty until the month changed.
    func reload() async {
        let wasShowingHeatmap = heatmap != nil || isLoadingHeatmap || heatmapFailed
        invalidateHeatmap()

        await load()

        if wasShowingHeatmap {
            await loadHeatmap()
        }
    }

    /// Fetches the heatmap for the displayed month. No-op once it's loaded, so
    /// re-expanding the section doesn't refetch.
    func loadHeatmap() async {
        guard heatmap == nil, !isLoadingHeatmap else { return }

        let start = dayBoundary.dayKey(for: month)
        let lastDay = dayBoundary.month(containing: month, shiftedBy: 1)
        guard let end = dayBoundary.key(dayBoundary.dayKey(for: lastDay), shiftedBy: -1) else { return }

        heatmapGeneration += 1
        let generation = heatmapGeneration
        isLoadingHeatmap = true
        heatmapFailed = false
        defer {
            if generation == heatmapGeneration {
                isLoadingHeatmap = false
            }
        }
        do {
            let result = try await client.hourlyHeatmap(from: start, to: end)
            guard generation == heatmapGeneration else { return }
            heatmap = result
        } catch is CancellationError {
            // Leaving History or collapsing the section cancels its view task.
        } catch {
            guard generation == heatmapGeneration else { return }
            heatmapFailed = true
        }
    }

    private func invalidateHeatmap() {
        heatmapGeneration += 1
        isLoadingHeatmap = false
        heatmapFailed = false
        heatmap = nil
    }
}
