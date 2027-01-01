//
//  GoalEditorView.swift
//  TimeHex
//

import SwiftUI

/// Create or edit a goal: what it's called, which buckets feed it, how much it
/// counts, and the min/max window for each kind of day.
///
/// Pushed rather than presented, because it is long enough that a sheet would
/// spend most of its height scrolled — the web makes it a page for the same
/// reason.
///
/// An existing goal is loaded here rather than handed in: `goal/all` carries
/// neither the goal's buckets nor its ranges, so the form needs two more reads
/// (`goal/[id]` and `goal/ranges/[id]`) whatever the list already knows.
struct GoalEditorView: View {
    let store: GoalManagementStore
    /// Nil when creating.
    let goalId: Int?
    /// The **account** timezone, which decides what "today" the override
    /// shortcut opens on and how its date picker reads.
    let timeZone: TimeZone

    @State private var draft: GoalDraft?
    @State private var loadFailed = false
    @Environment(\.dismiss) private var dismiss

    private var isCreating: Bool {
        goalId == nil
    }

    var body: some View {
        Group {
            if let draft = Binding($draft) {
                form(draft)
            } else if loadFailed {
                ContentUnavailableView {
                    Label("Couldn't load this goal", systemImage: "exclamationmark.triangle")
                } description: {
                    Text("It may have been changed on another device — saving a goal replaces it with a new one.")
                }
            } else {
                ProgressView()
            }
        }
        .navigationTitle(isCreating ? "New goal" : "Edit goal")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
        .task { await load() }
    }

    /// The form needs two things: this goal, and the bucket lists it picks
    /// from. They come from different requests and neither waits on the other.
    ///
    /// The catalog is loaded here rather than assumed, because the Goals tab
    /// pushes this screen without ever having loaded it — see
    /// `GoalManagementStore.loadIfNeeded`.
    private func load() async {
        async let catalog: Void = store.loadIfNeeded()
        await loadDraft()
        await catalog
    }

    private func loadDraft() async {
        guard draft == nil else { return }

        guard let goalId else {
            draft = GoalDraft(colorHex: Color.randomBucketHex())
            return
        }

        do {
            if let loaded = try await store.draft(forGoal: goalId) {
                draft = loaded
            } else {
                loadFailed = true
            }
        } catch {
            loadFailed = true
        }
    }

    // MARK: - Form

    private func form(_ draft: Binding<GoalDraft>) -> some View {
        let goal = draft.wrappedValue
        let code = goal.code.trimmingCharacters(in: .whitespacesAndNewlines)
        let name = goal.name.trimmingCharacters(in: .whitespacesAndNewlines)

        return ThemedForm {
            Section {
                BucketTile(
                    code: code.isEmpty ? "—" : code,
                    name: name.isEmpty ? "New goal" : name,
                    colorHex: goal.colorHex,
                    detail: "\(Self.percent(goal.weight)) weight",
                    isFavorite: goal.favorite,
                    // The row it stands in clips to about this.
                    radius: 26
                )
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("Preview"))
            }
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)

            IdentityFields(
                namePrompt: "Goal name",
                originalCode: draft.wrappedValue.originalCode,
                name: draft.name,
                code: draft.code,
                colorHex: draft.colorHex
            )

            weightSection(draft)
            if let error = store.loadError {
                LoadErrorBanner(error: error) { await store.load() }
            }
            if store.hasLoaded {
                bucketSection(draft)
            }
            shapeSection(draft)

            ForEach(draft.ranges, id: \.timeType) { range in
                rangeSection(range)
            }

            if let goalId {
                overrideSection(goalId: goalId)
                deleteSection(goalId: goalId)
            }
        }
    }

    private static func percent(_ weight: Double) -> String {
        weight.formatted(.percent.precision(.fractionLength(0 ... 2)))
    }

    private func weightSection(_ draft: Binding<GoalDraft>) -> some View {
        Section {
            Stepper(value: draft.weight, in: 0.05 ... 10, step: 0.05) {
                LabeledContent("Weight", value: Self.percent(draft.wrappedValue.weight))
            }

            Toggle("Favorite", isOn: draft.favorite)
        } footer: {
            SectionFooter {
                Text("Weight decides how much this goal pulls on the day's overall percentage, relative to your other goals.")
            }
        }
    }

    private func bucketSection(_ draft: Binding<GoalDraft>) -> some View {
        Section {
            NavigationLink {
                GoalBucketPicker(store: store, selection: draft.buckets)
            } label: {
                LabeledContent("Buckets") {
                    GoalBucketSummary(buckets: draft.wrappedValue.buckets.compactMap(store.bucket(id:)))
                }
            }
        } footer: {
            SectionFooter {
                if draft.wrappedValue.buckets.isEmpty {
                    Text("A goal needs at least one bucket — that's the time it counts.")
                        .foregroundStyle(Theme.Colors.error)
                }
            }
        }
    }

    private func shapeSection(_ draft: Binding<GoalDraft>) -> some View {
        Section {
            Picker("Applies to", selection: Binding(
                get: { draft.wrappedValue.shape },
                set: { draft.wrappedValue.apply(shape: $0) }
            )) {
                ForEach(GoalShape.allCases) { shape in
                    Text(shape.label).tag(shape)
                }
            }
            // Deliberately the Form's default (menu) style rather than
            // segmented: three segments can't fit "Weekdays vs weekends" on a
            // phone, and the abbreviation that would fit stops explaining what
            // the option does.
        } header: {
            SectionHeading(title: "Daily limits")
        } footer: {
            SectionFooter {
                if let impossible = draft.wrappedValue.impossibleRanges.first {
                    Text("\(impossible.timeType.label) has a minimum above its maximum, so it can never be met.")
                        .foregroundStyle(Theme.Colors.error)
                }
            }
        }
    }

    private func rangeSection(_ range: Binding<GoalRange>) -> some View {
        Section(heading: LocalizedStringKey(range.wrappedValue.timeType.label)) {
            DurationField(title: "Minimum", seconds: range.minimum)
            DurationField(title: "Maximum", seconds: range.maximum)
        }
    }

    private func overrideSection(goalId: Int) -> some View {
        Section {
            NavigationLink("Add a one-day override") {
                GoalOverrideEditorView(
                    store: store,
                    goalId: goalId,
                    dayKey: DayBoundary(timeZone: timeZone).dayKey(for: Date()),
                    overrideId: nil,
                    timeZone: timeZone
                )
            }
        } footer: {
            SectionFooter {
                Text("""
                An override replaces this goal's window for a single day. To change one you already made, \
                open that day from History and tap its goal.
                """)
            }
        }
    }

    private func deleteSection(goalId: Int) -> some View {
        Section {
            DeleteButton(
                title: "Delete Goal",
                confirmationTitle: "Delete this goal?",
                message: "It stops counting from now on. Days you have already recorded keep reporting against it."
            ) {
                Task {
                    if await store.delete(id: goalId) {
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
                    .disabled(draft?.isValid != true || !store.canEdit || !store.hasLoaded)
            }
        }
    }

    /// Saves, and only leaves the screen once the write actually landed.
    ///
    /// Dismissing first would throw the draft away on a rejection — and when
    /// this editor was pushed from the Goals tab there is no alert behind it to
    /// report the failure, so the save would appear to have worked. The
    /// toolbar's spinner covers the wait.
    private func save() {
        guard let draft else { return }

        Task {
            let saved: Bool = if let goalId {
                await store.update(id: goalId, to: draft)
            } else {
                await store.create(draft)
            }

            if saved {
                dismiss()
            }
        }
    }
}

/// The goal's buckets, as chips that collapse to a count when they don't fit.
struct GoalBucketSummary: View {
    let buckets: [Bucket]

    var body: some View {
        if buckets.isEmpty {
            Text("None")
                .foregroundStyle(Theme.Colors.muted)
        } else {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 4) {
                    ForEach(buckets) { bucket in
                        BucketChip(code: bucket.code, colorHex: bucket.color, size: .compact)
                    }
                }
                Text("\(buckets.count) selected")
                    .foregroundStyle(Theme.Colors.muted)
            }
        }
    }
}

/// Multi-select over every bucket a goal may name.
///
/// Soft-deleted buckets are listed too, in their own section: a goal can
/// legitimately still count time from a bucket that is no longer startable, and
/// hiding them would drop them from the goal the next time it was saved.
struct GoalBucketPicker: View {
    let store: GoalManagementStore
    @Binding var selection: [Int]

    var body: some View {
        ThemedList {
            section("Buckets", buckets: store.activeBuckets)

            if !store.deletedBuckets.isEmpty {
                section("Deleted buckets", buckets: store.deletedBuckets)
            }
        }
        .navigationTitle("Buckets")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func section(_ title: LocalizedStringKey, buckets: [Bucket]) -> some View {
        Section(heading: title) {
            ForEach(buckets) { bucket in
                Button {
                    toggle(bucket.id)
                } label: {
                    HStack(spacing: Theme.Metrics.rowSpacing) {
                        ChipColumn(code: bucket.code, colorHex: bucket.color)
                        Text(bucket.name)
                            .foregroundStyle(Theme.Colors.highlighted)
                        Spacer(minLength: 8)
                        if selection.contains(bucket.id) {
                            Image(systemName: "checkmark")
                                .foregroundStyle(Theme.Colors.primary)
                        }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selection.contains(bucket.id) ? [.isButton, .isSelected] : .isButton)
            }
        }
    }

    private func toggle(_ bucketId: Int) {
        if let index = selection.firstIndex(of: bucketId) {
            selection.remove(at: index)
        } else {
            // Sorted so the request body is stable between edits.
            selection = (selection + [bucketId]).sorted()
        }
    }
}
