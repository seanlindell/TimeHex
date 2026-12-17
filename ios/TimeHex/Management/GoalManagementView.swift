//
//  GoalManagementView.swift
//  TimeHex
//

import SwiftUI

/// Every active goal, as a list to edit rather than rings to read.
///
/// The Goals tab already shows how today is going; this is the other half —
/// what the goals actually are. Deleting one here ends it from now on; the days
/// already recorded keep reporting against it, which is why there is no
/// "deleted goals" section to restore from.
struct GoalManagementView: View {
    let store: GoalManagementStore
    let timeZone: TimeZone

    var body: some View {
        List {
            if store.isOffline || store.loadError != nil {
                Section { statusBanner }
                    .listRowBackground(Color.clear)
            }

            goalSection
        }
        .navigationTitle("Goals")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
        .refreshable { await store.load() }
        .task { await store.load() }
        .alert("Couldn't do that", isPresented: store.actionErrorBinding) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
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
            if store.goals.isEmpty, store.hasLoaded || store.loadError == nil {
                Text(store.hasLoaded ? "No goals yet. Add one to start measuring your days." : "Loading…")
                    .foregroundStyle(Theme.Colors.secondaryLabel)
            } else {
                ForEach(store.goals) { goal in
                    NavigationLink {
                        GoalEditorView(store: store, goalId: goal.id, timeZone: timeZone)
                    } label: {
                        GoalManagementRow(goal: goal)
                    }
                    .swipeActions(edge: .trailing) {
                        Button("Delete", systemImage: "trash", role: .destructive) {
                            Task { await store.delete(id: goal.id) }
                        }
                        .tint(Theme.Colors.danger)
                    }
                    .disabled(!store.canEdit)
                }
            }
        } footer: {
            Text("A goal is a group of buckets with a daily minimum, maximum, or both. Its weight sets how much it counts.")
        }
    }

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            if store.isMutating {
                ProgressView()
            } else {
                NavigationLink {
                    GoalEditorView(store: store, goalId: nil, timeZone: timeZone)
                } label: {
                    Label("New goal", systemImage: "plus")
                }
                .disabled(!store.canEdit)
            }
        }
    }
}

/// One goal as a list row: its chip and name, plus the two things that aren't
/// visible anywhere else — its weight, and whether it's a favorite.
struct GoalManagementRow: View {
    let goal: Goal

    var body: some View {
        HStack(spacing: Theme.Metrics.rowSpacing) {
            BucketChip(code: goal.code, colorHex: goal.color, size: .compact)

            VStack(alignment: .leading, spacing: 2) {
                Text(goal.name)
                    .foregroundStyle(Theme.Colors.label)
                    .lineLimit(1)

                Text(goal.weight.formatted(.percent.precision(.fractionLength(0 ... 2))) + " weight")
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
            }

            Spacer(minLength: 8)

            if goal.favorite {
                Image(systemName: "star.fill")
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.primary)
                    .accessibilityLabel(Text("Favorite"))
            }
        }
    }
}

#Preview("Goal row") {
    List {
        GoalManagementRow(goal: Goal(
            id: 5, name: "Focus time", code: "FOCU", color: "#22c55e",
            userId: 7, favorite: true, weight: 1.5
        ))
    }
}
