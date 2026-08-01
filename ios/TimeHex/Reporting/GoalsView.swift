//
//  GoalsView.swift
//  TimeHex
//

import SwiftUI

/// The Goals tab: how today is going against every active goal.
///
/// What it adds over the web is that the per-goal rings include the running
/// flow, so a goal you are actively working toward fills as you watch. Tapping
/// a ring opens that goal's setup; long-pressing it offers today's override,
/// which is the change people actually want to make while looking at a goal
/// they are about to miss.
struct GoalsView: View {
    let store: GoalProgressStore
    let goalStore: GoalManagementStore
    let timeZoneStore: AccountTimeZoneStore
    let monitor: NetworkMonitor

    @State private var route: GoalRoute?
    @Environment(\.scenePhase) private var scenePhase

    private var columns: [GridItem] {
        [GridItem(.adaptive(minimum: 150), spacing: 12)]
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    statusBanner

                    if let percentage = store.dayPercentage {
                        DayCompletionRing(percentage: percentage, caption: "Goal Progress")
                            .padding(.top, 8)
                    }

                    if store.goals.isEmpty {
                        emptyState
                    } else {
                        goalGrid
                    }
                }
                .padding(.horizontal, Theme.Metrics.contentPadding)
                .padding(.bottom, 24)
            }
            .background(Theme.Colors.background)
            .navigationTitle("Goals")
            .toolbar { toolbarContent }
            .navigationDestination(item: $route) { route in
                destination(for: route)
            }
            .refreshable { await store.load() }
            .task { await store.load() }
            .onChange(of: scenePhase) { _, phase in
                // Goal totals move while the app is away — a flow keeps running,
                // and time tracked on the web counts too.
                if phase == .active {
                    Task { await store.load() }
                }
            }
            .onChange(of: monitor.reconnectCount) { _, _ in
                Task { await store.load() }
            }
            // A goal saved or overridden anywhere in the app changes what these
            // rings measure, so the progress read has to follow it.
            .onChange(of: goalStore.catalog.value) { _, _ in
                Task { await store.load() }
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            NavigationLink {
                GoalManagementView(store: goalStore, timeZone: timeZoneStore.timeZone)
            } label: {
                Label("Manage goals", systemImage: "slider.horizontal.3")
            }
        }
    }

    @ViewBuilder
    private func destination(for route: GoalRoute) -> some View {
        switch route {
        case let .edit(goalId):
            GoalEditorView(store: goalStore, goalId: goalId, timeZone: timeZoneStore.timeZone)
        case let .override(goalId, overrideId):
            GoalOverrideEditorView(
                store: goalStore,
                goalId: goalId,
                dayKey: DayBoundary(timeZone: timeZoneStore.timeZone).dayKey(for: Date()),
                overrideId: overrideId,
                timeZone: timeZoneStore.timeZone
            )
        }
    }

    @ViewBuilder
    private var statusBanner: some View {
        if store.isOffline {
            OfflineBanner(hasCachedData: store.hasLoaded)
        } else if let error = store.loadError {
            LoadErrorBanner(error: error) { await store.load() }
        }
    }

    private var goalGrid: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(today)
                    .font(Theme.Typography.sectionTitle)
                Spacer()
                Text("\(store.metCount) of \(store.goals.count) met")
                    .font(.subheadline)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
            }

            LazyVGrid(columns: columns, spacing: 12) {
                ForEach(store.goals) { goal in
                    Button {
                        route = .edit(goalId: goal.goalId)
                    } label: {
                        GoalStatusCard(goal: goal)
                    }
                    .buttonStyle(.plain)
                    .contextMenu {
                        Button("Edit goal", systemImage: "slider.horizontal.3") {
                            route = .edit(goalId: goal.goalId)
                        }
                        Button(
                            goal.overrideId == nil ? "Override today" : "Edit today's override",
                            systemImage: "calendar.badge.exclamationmark"
                        ) {
                            route = .override(goalId: goal.goalId, overrideId: goal.overrideId)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var emptyState: some View {
        if store.hasLoaded {
            ContentUnavailableView {
                Label("No active goals", systemImage: "target")
            } description: {
                Text("A goal groups buckets and gives them a daily minimum or maximum. Add one to start measuring your days.")
            } actions: {
                NavigationLink("Add a goal") {
                    GoalEditorView(store: goalStore, goalId: nil, timeZone: timeZoneStore.timeZone)
                }
            }
            .padding(.top, 40)
        } else if store.loadError == nil {
            ProgressView()
                .padding(.top, 60)
        }
    }

    /// Dated in the **account** timezone: this is the server's today, which is
    /// not necessarily the device's.
    private var today: String {
        var style = Date.FormatStyle(date: .abbreviated, time: .omitted)
        style.timeZone = timeZoneStore.timeZone
        return Date().formatted(style)
    }
}

/// Where a tap on the Goals tab leads.
///
/// One destination enum rather than a `NavigationLink` per card, because the
/// card's primary tap and its context-menu items push different screens for the
/// same goal.
enum GoalRoute: Hashable, Identifiable {
    case edit(goalId: Int)
    case override(goalId: Int, overrideId: Int?)

    var id: String {
        switch self {
        case let .edit(goalId): "edit-\(goalId)"
        case let .override(goalId, overrideId): "override-\(goalId)-\(overrideId ?? 0)"
        }
    }
}
