//
//  DayDetailView.swift
//  TimeHex
//

import SwiftUI

/// One day in full: goal completion, goal-by-goal outcomes, where the time
/// went, and every entry.
///
/// The counterpart of the web's `/day/[date]` page, and reachable from the same
/// two places the web reaches it from — the history calendar, and today.
///
/// Entries here are read-only — they are editable on the Track tab for today,
/// and editing a past day's entries was never part of M4. The one thing this
/// screen *can* change is a goal's window for the day it is showing: an
/// override is per-day, and this is the only screen that knows an existing
/// override's id (`composite/day` reports it), so there is nowhere else in the
/// app a past day's override could be reached from.
/// Which goal the day screen's override editor is open on.
///
/// Carries the override id alongside the goal so the editor knows whether it is
/// creating one or changing the one this day already has — `composite/day` is
/// the only endpoint that reports that id.
struct DayOverrideRoute: Hashable, Identifiable {
    let goalId: Int
    let overrideId: Int?

    var id: String {
        "\(goalId)-\(overrideId ?? 0)"
    }
}

struct DayDetailView: View {
    let timeZone: TimeZone
    /// Drives the per-goal override editor.
    let goalStore: GoalManagementStore
    /// Lets the user step through days without going back to the calendar.
    var onSelectDay: ((String) -> Void)?

    /// Owned here rather than injected: this screen is built inside a
    /// `navigationDestination` closure, which SwiftUI re-runs on every redraw
    /// of the presenting view. A store passed in would be a *new* store each
    /// time, throwing away whatever the last load put in it — the screen would
    /// sit on "Loading…" forever. `@State` survives those rebuilds, and the
    /// `.id(dayKey)` on the destination is what makes a different day get a
    /// different store.
    @State private var store: DayDetailStore
    /// Which goal's override is being edited, if any.
    @State private var overrideRoute: DayOverrideRoute?

    init(
        dayKey: String,
        client: APIClient,
        connectivity: any ConnectivityReporting,
        timeZone: TimeZone,
        goalStore: GoalManagementStore,
        onSelectDay: ((String) -> Void)? = nil
    ) {
        self.timeZone = timeZone
        self.goalStore = goalStore
        self.onSelectDay = onSelectDay
        _store = State(
            initialValue: DayDetailStore(dayKey: dayKey, client: client, connectivity: connectivity)
        )
    }

    private var slices: [BucketSlice] {
        store.composite.bucketTotals
    }

    private var dayBoundary: DayBoundary {
        DayBoundary(timeZone: timeZone)
    }

    var body: some View {
        ThemedList {
            if store.isOffline || store.loadError != nil {
                Section {
                    statusBanner
                }
            }

            if store.isEmpty {
                Section {
                    ContentUnavailableView {
                        Label("Nothing tracked", systemImage: "calendar.badge.exclamationmark")
                    } description: {
                        Text("No entries and no active goals for this day.")
                    }
                }
                .listRowBackground(Color.clear)
            } else {
                bandSection
                goalSection
                bucketSection
                entrySection
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
        .refreshable { await store.load() }
        .task { await store.load() }
        // An override rewrites this day's goal windows and its percentage, so
        // the report has to be re-read once one is saved.
        .onChange(of: goalStore.catalog.value) { _, _ in
            Task { await store.load() }
        }
        .navigationDestination(item: $overrideRoute) { route in
            GoalOverrideEditorView(
                store: goalStore,
                goalId: route.goalId,
                dayKey: store.dayKey,
                overrideId: route.overrideId,
                timeZone: timeZone
            )
        }
    }

    // MARK: - Sections

    @ViewBuilder
    private var statusBanner: some View {
        if store.isOffline {
            OfflineBanner(hasCachedData: store.hasLoaded)
        } else if let error = store.loadError {
            LoadErrorBanner(error: error) { await store.load() }
        }
    }

    @ViewBuilder
    private var bandSection: some View {
        if let start = dayBoundary.date(fromKey: store.dayKey).map(dayBoundary.startOfDay(for:)), store.hasLoaded {
            Section {
                DayBand(
                    blocks: store.composite.entries.map(DayBandBlock.init(entry:)),
                    dayStart: start,
                    dayEnd: dayBoundary.startOfNextDay(for: start),
                    timeZone: timeZone,
                    now: Date()
                )
                .padding(.vertical, 6)
            }
        }
    }

    private var metCount: Int {
        store.composite.goalStatuses.count(where: \.status.isMet)
    }

    @ViewBuilder
    private var goalSection: some View {
        if !store.composite.goalStatuses.isEmpty {
            Section {
                ScoreSummary(
                    percentage: store.composite.dayPercentage,
                    metCount: metCount,
                    goalCount: store.composite.goalStatuses.count,
                    tracked: store.composite.trackedTotal
                )
                .padding(.vertical, 8)

                ForEach(store.composite.goalStatuses) { goal in
                    Button {
                        overrideRoute = DayOverrideRoute(goalId: goal.goalId, overrideId: goal.overrideId)
                    } label: {
                        GoalRow(goal: goal)
                    }
                    .buttonStyle(.plain)
                }
            } footer: {
                SectionFooter {
                    Text("Tap a goal to change its minimum and maximum for this day only.")
                }
            }
        }
    }

    @ViewBuilder
    private var bucketSection: some View {
        if !slices.isEmpty {
            Section {
                BucketBars(slices: slices, total: store.composite.trackedTotal)
                    .padding(.vertical, 8)
            } header: {
                SectionHeading(title: "Buckets")
            }
        }
    }

    private var entrySection: some View {
        Section {
            if store.entries.isEmpty, store.hasLoaded || store.loadError == nil {
                Text(store.hasLoaded ? "No entries this day." : "Loading…")
                    .foregroundStyle(Theme.Colors.muted)
            } else {
                ForEach(store.entries) { entry in
                    EntryRow(entry: entry, timeZone: timeZone)
                }
            }
        } header: {
            SectionHeading(title: "Entries") {
                Text(DurationFormatter.compact(seconds: store.composite.trackedTotal))
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        if let onSelectDay {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("Previous day", systemImage: "chevron.backward") {
                    if let previous = dayBoundary.key(store.dayKey, shiftedBy: -1) {
                        onSelectDay(previous)
                    }
                }
                Button("Next day", systemImage: "chevron.forward") {
                    if let next = dayBoundary.key(store.dayKey, shiftedBy: 1) {
                        onSelectDay(next)
                    }
                }
            }
        }
    }

    private var title: String {
        guard let date = dayBoundary.date(fromKey: store.dayKey) else { return store.dayKey }
        let style = DayBoundary(timeZone: timeZone).accountStyle(Date.FormatStyle(date: .abbreviated, time: .omitted))
        return date.formatted(style)
    }
}

extension DayBandBlock {
    init(entry: DayEntry) {
        self.init(
            id: entry.id,
            start: Epoch.date(seconds: entry.ownedStartTime),
            end: Epoch.date(seconds: entry.ownedEndTime),
            code: entry.timeBucketCode ?? "—",
            name: entry.timeBucketName ?? "No bucket",
            note: entry.description.flatMap { $0.isEmpty ? nil : $0 },
            colorHex: entry.timeBucketColor
        )
    }

    init(entry: Entry) {
        self.init(
            id: entry.id,
            start: entry.ownedStartDate,
            end: entry.ownedEndDate,
            code: entry.timeBucketCode ?? "—",
            name: entry.timeBucketName ?? "No bucket",
            note: entry.description.flatMap { $0.isEmpty ? nil : $0 },
            colorHex: entry.timeBucketColor
        )
    }
}
