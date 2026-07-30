//
//  GoalsView.swift
//  TimeHex
//

import SwiftUI

/// The Goals tab: how today is going against every active goal.
///
/// Read-only by design — creating and editing goals is M6 work. What it adds
/// over the web is that the per-goal rings include the running flow, so a goal
/// you are actively working toward fills as you watch.
struct GoalsView: View {
    let store: GoalProgressStore
    let timeZoneStore: AccountTimeZoneStore
    let monitor: NetworkMonitor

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
                    GoalStatusCard(goal: goal)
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
                Text("Goals you set up on the web show today's progress here. Creating them in the app is coming later.")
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
