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
        List {
            if store.isOffline || store.loadError != nil {
                Section {
                    statusBanner
                }
                .listRowBackground(Color.clear)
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
                completionSection
                goalSection
                distributionSection
                entrySection
            }
        }
        .listStyle(.insetGrouped)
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
    private var completionSection: some View {
        if store.hasLoaded, !store.composite.goalStatuses.isEmpty {
            Section {
                DayCompletionRing(
                    percentage: store.composite.dayPercentage,
                    size: 140,
                    caption: "Goal Progress"
                )
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
            }
            .listRowBackground(Color.clear)
        }
    }

    @ViewBuilder
    private var goalSection: some View {
        if !store.composite.goalStatuses.isEmpty {
            Section {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                    ForEach(store.composite.goalStatuses) { goal in
                        // A `Button` driving `navigationDestination`, not a
                        // `NavigationLink`: the whole grid is one `List` row, and
                        // several links inside one row collapse into a single
                        // destination — every card would open the same goal — and
                        // each one draws a disclosure chevron that means nothing
                        // on a grid tile.
                        Button {
                            overrideRoute = DayOverrideRoute(goalId: goal.goalId, overrideId: goal.overrideId)
                        } label: {
                            GoalStatusCard(goal: goal)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.vertical, 4)
            } header: {
                Text("Goals")
            } footer: {
                Text("Tap a goal to change its minimum and maximum for this day only.")
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
        }
    }

    @ViewBuilder
    private var distributionSection: some View {
        if !slices.isEmpty {
            Section("Where the time went") {
                BucketDonutChart(slices: slices, total: store.composite.trackedTotal)
                    .padding(.vertical, 8)
            }
        }
    }

    private var entrySection: some View {
        Section {
            if store.entries.isEmpty, store.hasLoaded || store.loadError == nil {
                Text(store.hasLoaded ? "No entries this day." : "Loading…")
                    .foregroundStyle(Theme.Colors.secondaryLabel)
            } else {
                ForEach(store.entries) { entry in
                    EntryRow(entry: entry, timeZone: timeZone)
                }
            }
        } header: {
            HStack {
                Text("Entries")
                Spacer()
                Text(DurationFormatter.compact(seconds: store.composite.trackedTotal))
                    .font(Theme.Typography.duration)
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
