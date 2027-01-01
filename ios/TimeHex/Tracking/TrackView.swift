//
//  TrackView.swift
//  TimeHex
//

import SwiftUI

/// The Track tab: what's running now, and everything logged today.
///
/// Both live on one screen because they are the same question asked twice —
/// starting or stopping a flow immediately changes today's list, and having to
/// switch tabs to see the result would make every action feel unconfirmed.
struct TrackView: View {
    let store: TrackingStore
    let timeZoneStore: AccountTimeZoneStore
    let settingsStore: AccountSettingsStore
    let monitor: NetworkMonitor
    /// Passed to the bucket and tag pickers so their footers can push
    /// management instead of linking out to the web.
    let bucketStore: BucketManagementStore
    let tagStore: TagManagementStore
    /// Reached from the day summary, for editing a past day's goal overrides.
    let goalStore: GoalManagementStore
    /// Only needed to build a `DayDetailStore` for the day-summary push.
    let session: SessionStore

    @State private var sheet: TrackSheet?
    @State private var entryPendingDeletion: Entry?
    /// The day whose summary is pushed, as a `yyyy-MM-dd` key.
    @State private var selectedDay: String?
    @Environment(\.scenePhase) private var scenePhase

    private var timeZone: TimeZone {
        timeZoneStore.timeZone
    }

    /// Writes are refused while offline (there is no queue until Phase 8) and
    /// while another one is in flight, so a double tap can't stop a flow twice.
    private var canEdit: Bool {
        !store.isOffline && !store.isMutating
    }

    var body: some View {
        NavigationStack {
            ThemedList {
                Section {
                    statusBanner
                    flowCard
                        .listRowInsets(EdgeInsets(top: 8, leading: 0, bottom: 8, trailing: 0))
                }
                .listRowBackground(Color.clear)

                todaySection
            }
            .navigationTitle("Track")
            .toolbar { toolbarContent }
            .refreshable {
                // Today's entries follow the account's day ownership, so the
                // running timer has to be counted under the same, current one.
                async let settings = settingsStore.refresh(using: session.client)
                await store.load()
                _ = await settings
            }
            .task(id: timeZone) {
                let boundary = DayBoundary(timeZone: timeZone)
                var day = boundary.startOfDay(for: Date())
                await store.loadDay(startingAt: day)
                while !Task.isCancelled {
                    let now = Date()
                    if day != boundary.startOfDay(for: now) {
                        day = boundary.startOfDay(for: now)
                        await store.loadDay(startingAt: day)
                        continue
                    }
                    let delay = boundary.startOfNextDay(for: now).timeIntervalSince(now)
                    do { try await Task.sleep(for: .seconds(max(1, delay))) } catch { return }
                }
            }
            .onChange(of: scenePhase) { _, phase in
                // The flow may have been started or stopped on the web while the
                // app was away; the on-screen timer is right either way, but what
                // it's timing may not be.
                if phase == .active {
                    Task { await store.loadDay(startingAt: timeZoneStore.dayBoundary.startOfDay(for: Date())) }
                }
            }
            .onChange(of: monitor.reconnectCount) { _, _ in
                Task { await store.load() }
            }
            .onReceive(NotificationCenter.default.publisher(for: PhoneWatchLink.flowChanged)) { _ in
                Task { await store.refresh() }
            }
            .sheet(item: $sheet) { sheet in
                sheetContent(for: sheet)
            }
            .alert("Couldn't do that", isPresented: errorAlertBinding) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
            .confirmationDialog(
                "Delete this entry?",
                isPresented: deleteConfirmationBinding,
                titleVisibility: .visible,
                presenting: entryPendingDeletion
            ) { entry in
                Button("Delete", role: .destructive) {
                    Task {
                        let result = await store.deleteEntry(id: entry.id)
                        if !result.success {
                            store.actionError = result.message
                        }
                    }
                }
            } message: { _ in
                Text("The time it recorded is removed from today's totals and your goals.")
            }
            .navigationDestination(item: $selectedDay) { day in
                DayDetailView(
                    dayKey: day,
                    client: session.client,
                    connectivity: monitor,
                    timeZone: timeZone,
                    goalStore: goalStore,
                    onSelectDay: { selectedDay = $0 }
                )
                .id(day)
            }
        }
    }

    // MARK: - Sections

    @ViewBuilder
    private var statusBanner: some View {
        if store.isOffline {
            OfflineBanner(hasCachedData: store.hasLoaded)
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
        } else if let error = store.loadError {
            LoadErrorBanner(error: error) { await store.refresh() }
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
        }
    }

    private var flowCard: some View {
        // One value for both what the card draws and what its actions send,
        // so a tap goes with the timer on screen even when a refresh has
        // already published another one the card hasn't redrawn for.
        let shown = store.flow
        return CurrentFlowCard(
            flow: shown,
            tags: store.flowTags,
            timeZone: timeZone,
            quickStartBuckets: Array(store.orderedBuckets.prefix(4)),
            canEdit: canEdit,
            onStart: { sheet = .startFlow },
            onQuickStart: { bucketId in Task { await store.startFlow(bucketId: bucketId) } },
            onSwitch: { sheet = .switchFlow },
            onAdjust: { sheet = .adjustFlow(shown) },
            onSplit: { sheet = .splitFlow(shown) },
            onStop: { Task { await store.stopFlow() } },
            onEditTags: { sheet = .flowTags(shown) }
        )
    }

    private var todaySection: some View {
        Section {
            // An empty band looks like a recorded day with a cursor in it.
            if store.hasLoaded, !store.entries.isEmpty || isTimerOnToday {
                dayBand
                    .padding(.vertical, 6)
            }

            if store.entries.isEmpty, store.hasLoaded || store.loadError == nil {
                Text(store.hasLoaded ? "Nothing tracked yet today." : "Loading today…")
                    .foregroundStyle(Theme.Colors.muted)
            } else {
                ForEach(store.entries) { entry in
                    entryRow(entry)
                }
            }
        } header: {
            SectionHeading(title: "Today") {
                // Ticks once a minute rather than once a second: the total is
                // rendered to the minute, so a faster cadence would redraw the
                // header sixty times for every change it can show.
                TimelineView(.periodic(from: .now, by: 60)) { context in
                    Text(DurationFormatter.compact(seconds: store.trackedToday(
                        asOf: context.date,
                        boundary: timeZoneStore.dayBoundary,
                        fillType: settingsStore.entryFillType
                    )))
                }
            }
        }
    }

    /// Today so far, with the running timer growing at its end. Redrawn once a
    /// minute: a second is a hundredth of a point on it.
    private var dayBand: some View {
        TimelineView(.periodic(from: .now, by: 60)) { context in
            let now = store.clamped(context.date)
            let start = timeZoneStore.dayBoundary.startOfDay(for: now)
            DayBand(
                blocks: store.entries.map(DayBandBlock.init(entry:)) + runningBlock(from: start, to: now),
                dayStart: start,
                dayEnd: timeZoneStore.dayBoundary.startOfNextDay(for: start),
                timeZone: timeZone,
                now: now
            )
        }
    }

    /// False for a timer from before midnight that belongs to the day it started.
    private var isTimerOnToday: Bool {
        guard let start = store.flow.startDate, store.flow.isRunning else { return false }
        let today = timeZoneStore.dayBoundary.startOfDay(for: store.clamped(Date()))
        return settingsStore.entryFillType != .startTime || start >= today
    }

    /// The part of the running timer that is today's, by the account's rule for
    /// entries that cross midnight, so the band agrees with the total above it.
    private func runningBlock(from dayStart: Date, to now: Date) -> [DayBandBlock] {
        let owned = store.flow.ownedElapsed(asOf: now, dayStart: dayStart, fillType: settingsStore.entryFillType)
        guard store.flow.isRunning, owned > 0 else { return [] }
        let block = DayBandBlock(
            // No entry has it: the server's ids start at 1.
            id: 0,
            start: now.addingTimeInterval(-owned),
            end: now,
            code: store.flow.timeBucketCode ?? "—",
            name: store.flow.timeBucketName ?? "No bucket",
            note: store.flow.description.flatMap { $0.isEmpty ? nil : $0 },
            colorHex: store.flow.timeBucketColor
        )
        return [block]
    }

    private func entryRow(_ entry: Entry) -> some View {
        Button {
            sheet = .editEntry(entry)
        } label: {
            EntryRow(entry: entry, timeZone: timeZone)
        }
        .buttonStyle(.plain)
        .swipeActions(edge: .trailing) {
            Button(role: .destructive) {
                entryPendingDeletion = entry
            } label: {
                Label("Delete", systemImage: "trash")
            }
            // The app-wide green accent otherwise wins over the destructive
            // role's red, leaving Delete and Split identically coloured.
            .tint(Theme.Colors.error)

            Button {
                sheet = .splitEntry(entry)
            } label: {
                Label("Split", systemImage: "scissors")
            }
            .tint(Theme.Colors.primary)
        }
        .disabled(!canEdit)
    }

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        // Today's own detail screen — the same one History pushes, so goal
        // outcomes and the bucket split are one tap away from where the user
        // already is rather than two tabs over.
        ToolbarItem(placement: .topBarLeading) {
            Button("Day summary", systemImage: "chart.pie") {
                selectedDay = DayBoundary(timeZone: timeZone).dayKey(for: Date())
            }
        }

        ToolbarItem(placement: .topBarTrailing) {
            if store.isMutating {
                ProgressView()
            } else {
                Button("Add Entry", systemImage: "plus") {
                    sheet = .newEntry
                }
                .disabled(!canEdit || store.buckets.isEmpty)
            }
        }
    }

    // MARK: - Bindings

    private var errorAlertBinding: Binding<Bool> {
        Binding(
            get: { store.actionError != nil },
            set: {
                if !$0 {
                    store.actionError = nil
                }
            }
        )
    }

    private var deleteConfirmationBinding: Binding<Bool> {
        Binding(
            get: { entryPendingDeletion != nil },
            set: {
                if !$0 {
                    entryPendingDeletion = nil
                }
            }
        )
    }
}
