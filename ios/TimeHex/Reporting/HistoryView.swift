//
//  HistoryView.swift
//  TimeHex
//

import SwiftUI

/// The History tab: a month at a time, coloured by goal completion, with each
/// day opening its detail screen.
///
/// The equivalent of the web's month report, minus the bucket-totals section —
/// that reads from a different endpoint and isn't part of M4.
struct HistoryView: View {
    let store: HistoryStore
    let trackingRevision: Int?
    let session: SessionStore
    @Bindable var timeZoneStore: AccountTimeZoneStore
    let monitor: NetworkMonitor
    /// Handed to the day screen, which is where a past day's goal override is
    /// edited.
    let goalStore: GoalManagementStore

    /// The day whose detail screen is pushed, as a `yyyy-MM-dd` key.
    @State private var selectedDay: String?
    @Environment(\.scenePhase) private var scenePhase
    @State private var isShowingHeatmap = false

    private var timeZone: TimeZone {
        timeZoneStore.timeZone
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    statusBanner
                    monthHeader
                    averageLine

                    CalendarMonthGrid(
                        days: store.gridDays,
                        month: store.month,
                        boundary: store.dayBoundary,
                        record: { store.record(for: $0) },
                        isLoading: store.isLoading,
                        onSelect: { selectedDay = store.dayBoundary.dayKey(for: $0) }
                    )

                    heatmapSection
                }
                .padding(.horizontal, Theme.Metrics.contentPadding)
                .padding(.bottom, 24)
            }
            .background(Theme.Colors.background)
            .navigationTitle("History")
            .refreshable { await store.reload() }
            .task(id: trackingRevision) {
                guard let trackingRevision else { return }
                await store.updateTimeZone(timeZone)
                await store.loadIfNeeded(trackingRevision: trackingRevision)
            }
            .onChange(of: timeZone) { _, newZone in
                Task { await store.updateTimeZone(newZone) }
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active {
                    Task { await store.reload() }
                }
            }
            .onChange(of: monitor.reconnectCount) { _, _ in
                Task { await store.load() }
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
                // A new key means a different day and a different store, so the
                // screen has to be rebuilt rather than reused.
                .id(day)
            }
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

    private var monthHeader: some View {
        HStack {
            Button {
                Task { await store.showMonth(offsetBy: -1) }
            } label: {
                Image(systemName: "chevron.backward")
                    .font(.title3.weight(.semibold))
            }
            .accessibilityLabel("Previous month")

            Spacer()

            Text(monthTitle)
                .font(.title2.weight(.semibold))
                .monospacedDigit()

            Spacer()

            Button {
                Task { await store.showMonth(offsetBy: 1) }
            } label: {
                Image(systemName: "chevron.forward")
                    .font(.title3.weight(.semibold))
            }
            .accessibilityLabel("Next month")
        }
        .padding(.top, 8)
    }

    @ViewBuilder
    private var averageLine: some View {
        if let average = store.averagePercentage {
            HStack(spacing: 6) {
                Text("Average completion")
                    .font(.subheadline)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
                Text(CompletionGradient.text(average))
                    .font(.subheadline.weight(.bold))
                    .monospacedDigit()
                    .foregroundStyle(CompletionGradient.color(for: average))
            }
        } else if store.isLoading {
            ProgressView()
                .frame(height: 20)
        }
    }

    private var heatmapSection: some View {
        VStack(spacing: 12) {
            Button {
                withAnimation { isShowingHeatmap.toggle() }
            } label: {
                HStack {
                    Text("Hourly activity")
                        .font(Theme.Typography.sectionTitle)
                    Spacer()
                    Image(systemName: "chevron.down")
                        .rotationEffect(.degrees(isShowingHeatmap ? 0 : -90))
                        .foregroundStyle(Theme.Colors.secondaryLabel)
                }
                // Without this the `Spacer` between the label and the chevron
                // isn't hit-testable, and only the words themselves respond.
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if isShowingHeatmap {
                if let heatmap = store.heatmap {
                    HourlyHeatmapGrid(heatmap: heatmap)
                } else if store.heatmapFailed {
                    Button("Retry hourly activity") { Task { await store.loadHeatmap() } }
                } else {
                    ProgressView()
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 20)
                }
            }
        }
        .padding(.top, 8)
        // Only fetched once expanded — it's a second full-month scan the user
        // may never ask for.
        .task(id: heatmapTaskId) {
            if isShowingHeatmap {
                await store.loadHeatmap()
            }
        }
    }

    /// Re-runs the heatmap task when the section opens or the month changes.
    private var heatmapTaskId: String {
        "\(store.dayBoundary.timeZone.identifier)-\(isShowingHeatmap)-\(store.dayBoundary.dayKey(for: store.month))"
    }

    /// "July 2026" in the account timezone. Built from an empty `FormatStyle`
    /// with only the month and year added, since dropping a field from a
    /// preset (`.day(.omitted)`) needs iOS 18.
    private var monthTitle: String {
        let style = store.dayBoundary.accountStyle(Date.FormatStyle())
        return store.month.formatted(style.month(.wide).year())
    }
}
