//
//  GoalOverrideEditorView.swift
//  TimeHex
//

import SwiftUI

/// Create, change, or remove a one-day replacement for a goal's window.
///
/// The date is picked in the **account** timezone, because that is the day the
/// server files it under: an override stored as `2026-08-01` means Chicago's
/// first of August whatever the device thinks.
///
/// Failures here read differently from the rest of the API: `goaloverride/*`
/// puts user-facing copy ("A reason is required.") in `ResponseObject`, and the
/// store surfaces that rather than the developer-facing `Message`.
struct GoalOverrideEditorView: View {
    let store: GoalManagementStore
    let goalId: Int
    let dayKey: String
    /// Nil when creating one.
    let overrideId: Int?
    let timeZone: TimeZone

    @State private var date: Date
    @State private var minimum: Int?
    @State private var maximum: Int?
    @State private var reason = ""
    @State private var goalName: String?
    @State private var hasLoaded: Bool
    @Environment(\.dismiss) private var dismiss

    init(store: GoalManagementStore, goalId: Int, dayKey: String, overrideId: Int?, timeZone: TimeZone) {
        self.store = store
        self.goalId = goalId
        self.dayKey = dayKey
        self.overrideId = overrideId
        self.timeZone = timeZone
        _date = State(initialValue: DayBoundary(timeZone: timeZone).date(fromKey: dayKey) ?? Date())
        // Only an existing override has anything to fetch before the form is
        // meaningful; a new one is ready as soon as it appears.
        _hasLoaded = State(initialValue: overrideId == nil)
    }

    private var isCreating: Bool {
        overrideId == nil
    }

    private var trimmedReason: String {
        reason.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var isValid: Bool {
        !trimmedReason.isEmpty && !isImpossible
    }

    /// The server rejects this outright, so it is worth catching before the
    /// round-trip.
    private var isImpossible: Bool {
        guard let minimum, let maximum else { return false }
        return minimum > maximum
    }

    var body: some View {
        Form {
            if hasLoaded {
                detailSection
                limitSection
                reasonSection

                if let overrideId {
                    deleteSection(overrideId: overrideId)
                }
            } else {
                ProgressView()
            }
        }
        .navigationTitle(isCreating ? "New override" : "Edit override")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
        .task { await load() }
        .alert("Couldn't do that", isPresented: store.actionErrorBinding) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func load() async {
        goalName = await store.goalName(id: goalId)

        guard let overrideId, !hasLoaded else { return }

        if let override = try? await store.override(id: overrideId) {
            date = DayBoundary(timeZone: timeZone).date(fromKey: override.date) ?? date
            minimum = override.minimum
            maximum = override.maximum
            reason = override.reason
        }
        hasLoaded = true
    }

    // MARK: - Sections

    private var detailSection: some View {
        Section {
            LabeledContent("Goal", value: goalName ?? "Goal \(goalId)")

            DatePicker("Date", selection: $date, displayedComponents: .date)
                .environment(\.timeZone, timeZone)
        } footer: {
            Text("An override replaces this goal's normal minimum and maximum for the day you pick, and nothing else.")
        }
    }

    private var limitSection: some View {
        Section {
            DurationField(title: "Minimum", seconds: $minimum)
            DurationField(title: "Maximum", seconds: $maximum)
        } header: {
            Text("Limits for the day")
        } footer: {
            if isImpossible {
                Text("The minimum is above the maximum.")
                    .foregroundStyle(Theme.Colors.danger)
            } else if minimum == nil, maximum == nil {
                Text("With neither limit set, the goal counts as met for this day whatever you track.")
            }
        }
    }

    private var reasonSection: some View {
        Section {
            TextField("Why this day is different", text: $reason, axis: .vertical)
                .lineLimit(1 ... 3)
        } header: {
            Text("Reason")
        } footer: {
            Text("Required — it's what the day report shows next to the goal.")
                .foregroundStyle(trimmedReason.isEmpty ? Theme.Colors.danger : Theme.Colors.secondaryLabel)
        }
    }

    private func deleteSection(overrideId: Int) -> some View {
        Section {
            DeleteButton(
                title: "Delete Override",
                confirmationTitle: "Delete this override?",
                message: "The goal goes back to its normal limits for that day, and the day's percentage is recalculated."
            ) {
                dismiss()
                Task { await store.deleteOverride(id: overrideId) }
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        ToolbarItem(placement: .confirmationAction) {
            if store.isMutating {
                ProgressView()
            } else {
                Button("Save") { save() }
                    .disabled(!isValid || !hasLoaded || !store.canEdit)
            }
        }
    }

    private func save() {
        let input = GoalOverrideInput(
            timeGoalId: goalId,
            date: DayBoundary(timeZone: timeZone).dayKey(for: date),
            minimum: minimum,
            maximum: maximum,
            reason: trimmedReason
        )
        dismiss()

        Task {
            if let overrideId {
                await store.updateOverride(id: overrideId, to: input)
            } else {
                await store.createOverride(input)
            }
        }
    }
}
