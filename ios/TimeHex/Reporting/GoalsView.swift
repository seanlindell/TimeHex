//
//  GoalsView.swift
//  TimeHex
//

import SwiftUI

/// The Goals tab: how today is going against every active goal.
///
/// What it adds over the web is that each goal's bar includes the running
/// flow, so a goal you are actively working toward fills as you watch. Tapping
/// a goal opens that goal's setup; long-pressing it offers today's override,
/// which is the change people actually want to make while looking at a goal
/// they are about to miss.
struct GoalsView: View {
    let store: GoalProgressStore
    let goalStore: GoalManagementStore
    let timeZoneStore: AccountTimeZoneStore
    let monitor: NetworkMonitor

    @State private var route: GoalRoute?
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .title) private var scoreWidth: CGFloat = 112

    var body: some View {
        NavigationStack {
            ThemedList {
                if store.isOffline || store.loadError != nil {
                    Section { statusBanner }
                }

                if store.goals.isEmpty {
                    emptyState
                        .frame(maxWidth: .infinity)
                        .listRowBackground(Color.clear)
                } else {
                    goalSection
                }
            }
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

    private var goalSection: some View {
        Section {
            if let percentage = store.dayPercentage {
                scoreHeader(percentage: percentage)
                    .padding(.vertical, 8)
            }

            ForEach(store.goals) { goal in
                Button {
                    route = .edit(goalId: goal.goalId)
                } label: {
                    GoalRow(goal: goal)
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
        } footer: {
            SectionFooter {
                Text("Touch and hold a goal to change its limits for today only.")
            }
        }
    }

    private func scoreHeader(percentage: Double) -> some View {
        let clampedWidth = min(scoreWidth, 200)
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
            : AnyLayout(HStackLayout(spacing: 20))

        return layout {
            HexScore(percentage: percentage, width: clampedWidth, lineWidth: clampedWidth * 0.08) {
                Text(ScoreText.short(percentage))
                    .font(.custom(ManropeWeight.heavy.rawValue, fixedSize: clampedWidth * 0.235))
                    .tracking(-1)
                    .foregroundStyle(Theme.Colors.highlighted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .padding(.horizontal, clampedWidth * 0.16)
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("Goal progress")
                    .font(Theme.Typography.sectionTitle)
                    .foregroundStyle(Theme.Colors.highlighted)
                Text(today)
                    .foregroundStyle(Theme.Colors.muted)
                Text("\(store.metCount) of \(store.goals.count) goals met")
                    .foregroundStyle(Theme.Colors.text)
            }
            .font(Theme.Typography.subheadline)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(scoreSpoken(percentage: percentage)))
    }

    private func scoreSpoken(percentage: Double) -> String {
        "Goal completion \(CompletionGradient.text(percentage)), \(today), \(store.metCount) of \(store.goals.count) goals met"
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
        let style = timeZoneStore.dayBoundary.accountStyle(Date.FormatStyle(date: .abbreviated, time: .omitted))
        return Date().formatted(style)
    }
}

/// Where a tap on the Goals tab leads.
///
/// One destination enum rather than a `NavigationLink` per row, because the
/// row's primary tap and its context-menu items push different screens for the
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
