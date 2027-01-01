//
//  HistoryView.swift
//  TimeHex
//

import SwiftUI

/// The History tab: a month at a time, a hexagon a day filled by goal completion, with each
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
    @State private var isShowingHeatmap = false

    private var timeZone: TimeZone {
        timeZoneStore.timeZone
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    statusBanner

                    VStack(spacing: 18) {
                        monthHeader

                        CalendarMonthGrid(
                            days: store.gridDays,
                            month: store.month,
                            boundary: store.dayBoundary,
                            record: { store.record(for: $0) },
                            isLoading: store.isLoading,
                            onSelect: { selectedDay = store.dayBoundary.dayKey(for: $0) }
                        )
                        // Reaches into the panel's padding, for 44 points a day on every iPhone.
                        .padding(.horizontal, -8)
                    }
                    .panel(padding: 14)

                    heatmapSection
                        .panel()
                }
                .padding(.horizontal, Theme.Metrics.contentPadding)
                .padding(.bottom, 24)
            }
            .background(Theme.Colors.shell)
            .navigationTitle("History")
            .refreshable { await store.reload() }
            .task(id: trackingRevision) {
                guard let trackingRevision else { return }
                await store.loadIfNeeded(trackingRevision: trackingRevision, timeZone: timeZone)
            }
            .onChange(of: timeZone) { _, newZone in
                guard trackingRevision != nil else { return }
                Task { await store.updateTimeZone(newZone) }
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
        HStack(spacing: 4) {
            VStack(alignment: .leading, spacing: 2) {
                Text(monthTitle)
                    .font(Theme.Typography.sectionTitle)
                    .foregroundStyle(Theme.Colors.highlighted)
                averageLine
            }

            Spacer(minLength: 8)

            monthButton("Previous month", systemImage: "chevron.backward", offset: -1)
            monthButton("Next month", systemImage: "chevron.forward", offset: 1)
        }
        .padding(.leading, 4)
    }

    private func monthButton(_ title: LocalizedStringKey, systemImage: String, offset: Int) -> some View {
        Button {
            Task { await store.showMonth(offsetBy: offset) }
        } label: {
            Image(systemName: systemImage)
                .font(.body.weight(.semibold))
                .frame(width: 44, height: 44)
                .contentShape(.rect)
        }
        .accessibilityLabel(title)
    }

    /// One line whether or not the month has loaded, so the grid stays put.
    private var averageLine: some View {
        Group {
            if let average = store.averagePercentage {
                Text("\(Text(ScoreText.short(average)).foregroundStyle(Theme.Colors.highlighted).bold()) average completion")
            } else {
                Text(emptyAverage)
            }
        }
        .font(Theme.Typography.subheadline.monospacedDigit())
        .foregroundStyle(Theme.Colors.muted)
    }

    private var emptyAverage: LocalizedStringKey {
        if store.isLoading {
            return "Loading…"
        }
        return store.loadError == nil ? "No goal data this month" : "Couldn't load this month"
    }

    private var heatmapSection: some View {
        VStack(spacing: 12) {
            Button {
                withAnimation { isShowingHeatmap.toggle() }
            } label: {
                HStack {
                    Text("Hourly activity")
                        .font(Theme.Typography.sectionTitle)
                        .foregroundStyle(Theme.Colors.highlighted)
                    Spacer()
                    Image(systemName: "chevron.down")
                        .font(.footnote.weight(.bold))
                        .rotationEffect(.degrees(isShowingHeatmap ? 0 : -90))
                        .foregroundStyle(Theme.Colors.muted)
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
