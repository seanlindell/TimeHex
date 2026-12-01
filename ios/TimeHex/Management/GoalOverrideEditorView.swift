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
    /// The goal version the loaded override is stored on; nil until it loads.
    @State private var loadedGoalId: Int?
    @State private var loadState: LoadState
    @Environment(\.dismiss) private var dismiss

    /// Whether the override this screen is editing has actually been read.
    ///
    /// A third case rather than a bool, because "we tried and failed" must not
    /// look like "there is nothing to load": a blank form over a real override
    /// would let Save overwrite its date and limits with defaults.
    private enum LoadState {
        case loading
        case ready
        case failed
    }

    init(store: GoalManagementStore, goalId: Int, dayKey: String, overrideId: Int?, timeZone: TimeZone) {
        self.store = store
        self.goalId = goalId
        self.dayKey = dayKey
        self.overrideId = overrideId
        self.timeZone = timeZone
        _date = State(initialValue: DayBoundary(timeZone: timeZone).date(fromKey: dayKey) ?? Date())
        // Only an existing override has anything to fetch before the form is
        // meaningful; a new one is ready as soon as it appears.
        _loadState = State(initialValue: overrideId == nil ? .ready : .loading)
    }

    private var isCreating: Bool {
        overrideId == nil
    }

    /// The goal version a save names.
    ///
    /// Editing a goal creates a new version with a new id, and moves the
    /// overrides for that day and later onto it. So an existing override may
    /// now be stored on a newer version than the one the day report showed
    /// when this screen was opened, and the server accepts an override only on
    /// the version that scores its day. An existing override is therefore saved
    /// on the version it was loaded with; a new one on the version it was
    /// opened for.
    static func goalIdToSave(openedWith goalId: Int, loadedGoalId: Int?) -> Int {
        loadedGoalId ?? goalId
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
            switch loadState {
            case .ready:
                detailSection
                limitSection
                reasonSection

                if let overrideId {
                    deleteSection(overrideId: overrideId)
                }
            case .loading:
                ProgressView()
            case .failed:
                failureSection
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

    /// Reads the override being edited.
    ///
    /// A failure here is *not* recoverable by carrying on with an empty form:
    /// the override exists (its id came from the day report), so saving a blank
    /// one would replace its date and limits with this screen's defaults. Both
    /// a thrown error and a nil body therefore land in `.failed`, which offers
    /// a retry and no Save.
    private func load() async {
        goalName = await store.goalName(id: goalId)

        guard let overrideId, loadState != .ready else { return }
        loadState = .loading

        do {
            guard let override = try await store.override(id: overrideId) else {
                loadState = .failed
                return
            }

            date = DayBoundary(timeZone: timeZone).date(fromKey: override.date) ?? date
            loadedGoalId = override.timeGoalId
            if override.timeGoalId != goalId {
                goalName = await store.goalName(id: override.timeGoalId)
            }
            minimum = override.minimum
            maximum = override.maximum
            reason = override.reason
            loadState = .ready
        } catch {
            loadState = .failed
        }
    }

    // MARK: - Sections

    private var failureSection: some View {
        Section {
            ContentUnavailableView {
                Label("Couldn't load this override", systemImage: "exclamationmark.triangle")
            } description: {
                Text("It may have been deleted, or the server couldn't be reached.")
            } actions: {
                Button("Try Again") {
                    Task { await load() }
                }
            }
        }
        .listRowBackground(Color.clear)
    }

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
                Task {
                    if await store.deleteOverride(id: overrideId) {
                        dismiss()
                    }
                }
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
                    .disabled(!isValid || loadState != .ready || !store.canEdit)
            }
        }
    }

    private func save() {
        let input = GoalOverrideInput(
            timeGoalId: Self.goalIdToSave(openedWith: goalId, loadedGoalId: loadedGoalId),
            date: DayBoundary(timeZone: timeZone).dayKey(for: date),
            minimum: minimum,
            maximum: maximum,
            reason: trimmedReason
        )
        Task {
            // Only leave once the write landed. "An override already exists for
            // this goal on this day" is a routine rejection, and both screens
            // that push this one lack an alert to show it — dismissing first
            // would lose the reason and the limits with no explanation.
            let saved: Bool = if let overrideId {
                await store.updateOverride(id: overrideId, to: input)
            } else {
                await store.createOverride(input)
            }

            if saved {
                dismiss()
            }
        }
    }
}
