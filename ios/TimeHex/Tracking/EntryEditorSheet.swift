//
//  EntryEditorSheet.swift
//  TimeHex
//

import SwiftUI

/// Add or edit a completed entry.
///
/// One form for both because `entry/create` and `entry/edit` take the same
/// fields; only the title, the confirm button, and the presence of Delete
/// differ. Times are picked in the **account** timezone, matching where the
/// server will file them.
struct EntryEditorSheet: View {
    enum Mode {
        case create
        case edit
    }

    let mode: Mode
    let buckets: [Bucket]
    let tags: [Tag]
    let timeZone: TimeZone
    var catalogVersion: Int = 0
    var bucketStore: BucketManagementStore?
    var tagStore: TagManagementStore?
    var onSave: (EntryDraft) async -> ActionOutcome
    var onDelete: (() async -> ActionOutcome)?

    @State private var draft: EntryDraft
    @State private var isSubmitting = false
    @State private var submissionError: String?
    @State private var hasUnconfirmedCreate = false
    @State private var isConfirmingRetry = false
    @State private var isConfirmingDelete = false
    @Environment(\.dismiss) private var dismiss

    init(
        mode: Mode,
        draft: EntryDraft,
        buckets: [Bucket],
        tags: [Tag],
        timeZone: TimeZone,
        catalogVersion: Int = 0,
        bucketStore: BucketManagementStore? = nil,
        tagStore: TagManagementStore? = nil,
        onSave: @escaping (EntryDraft) async -> ActionOutcome,
        onDelete: (() async -> ActionOutcome)? = nil
    ) {
        self.mode = mode
        self.buckets = buckets
        self.tags = tags
        self.timeZone = timeZone
        self.catalogVersion = catalogVersion
        self.bucketStore = bucketStore
        self.tagStore = tagStore
        self.onSave = onSave
        self.onDelete = onDelete
        _draft = State(initialValue: draft)
    }

    private var isCreating: Bool {
        if case .create = mode {
            return true
        }
        return false
    }

    private var selectedBucket: Bucket? {
        buckets.first { $0.id == draft.bucketId }
    }

    private var selectedTags: [Tag] {
        tags.filter { draft.tagIds.contains($0.id) }
    }

    private var tagSelection: Binding<Set<Int>> {
        Binding(
            get: { Set(draft.tagIds) },
            set: { draft.tagIds = $0.sorted() }
        )
    }

    var body: some View {
        NavigationStack {
            Form {
                bucketSection
                timeSection
                descriptionSection
                tagSection

                if let onDelete {
                    Section {
                        // `.tint` as well as the destructive role: the role
                        // reddens the title but leaves the symbol on the app's
                        // green accent, so delete doesn't read as delete.
                        Button("Delete Entry", systemImage: "trash", role: .destructive) {
                            isConfirmingDelete = true
                        }
                        .tint(Theme.Colors.danger)
                        .confirmationDialog(
                            "Delete this entry?",
                            isPresented: $isConfirmingDelete,
                            titleVisibility: .visible
                        ) {
                            Button("Delete", role: .destructive) {
                                submit(onDelete)
                            }
                        } message: {
                            Text("The time it recorded is removed from today's totals and your goals.")
                        }
                    }
                }
            }
            .disabled(isSubmitting)
            .safeAreaInset(edge: .top) {
                if let submissionError {
                    Text(submissionError)
                        .foregroundStyle(Theme.Colors.danger)
                        .padding()
                        .frame(maxWidth: .infinity)
                        .background(.regularMaterial)
                }
            }
            .onChange(of: draft) { submissionError = nil }
            .onChange(of: catalogVersion) { _, newVersion in
                let pruned = TagPickerView.prunedSelection(
                    Set(draft.tagIds),
                    available: tags,
                    catalogVersion: newVersion
                )
                if pruned != Set(draft.tagIds) {
                    draft.tagIds = pruned.sorted()
                }
            }
            .navigationTitle(isCreating ? "New entry" : "Edit entry")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if isSubmitting {
                    ToolbarItem(placement: .principal) {
                        ProgressView().accessibilityLabel(isCreating ? "New entry, adding" : "Edit entry, updating")
                    }
                }
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                        .disabled(isSubmitting)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isCreating ? "Add" : "Save") {
                        if hasUnconfirmedCreate {
                            isConfirmingRetry = true
                        } else {
                            submit { await onSave(normalized) }
                        }
                    }
                    .disabled(isSubmitting || !draft.isValid)
                    .confirmationDialog("Add this entry again?", isPresented: $isConfirmingRetry, titleVisibility: .visible) {
                        Button("Add Again") {
                            submit { await onSave(normalized) }
                        }
                    } message: {
                        Text("The previous request may have succeeded. Adding again could create a duplicate.")
                    }
                }
            }
        }
        .interactiveDismissDisabled(isSubmitting)
    }

    private func submit(_ action: @escaping () async -> ActionOutcome) {
        guard !isSubmitting else { return }
        isSubmitting = true
        submissionError = nil
        Task {
            let result = await action()
            if result.success {
                dismiss()
            } else {
                // Changing the draft or a later refusal cannot rule out an earlier write.
                if isCreating, result.isUnconfirmed {
                    hasUnconfirmedCreate = true
                }
                submissionError = result.message
                isSubmitting = false
                AccessibilityNotification.Announcement(result.message).post()
            }
        }
    }

    /// What actually gets sent: the description trimmed, everything else as
    /// picked. An empty string is kept rather than dropped, because that is the
    /// only way `entry/edit` can clear a description it already has.
    private var normalized: EntryDraft {
        var normalized = draft
        normalized.description = draft.description.trimmingCharacters(in: .whitespacesAndNewlines)
        return normalized
    }

    private var bucketSection: some View {
        Section {
            NavigationLink {
                BucketPickerDestination(
                    buckets: buckets,
                    selectedId: draft.bucketId,
                    manageStore: bucketStore,
                    onSelect: { draft.bucketId = $0 }
                )
            } label: {
                BucketFieldLabel(bucket: selectedBucket)
            }
        }
    }

    private var timeSection: some View {
        let problem = draft.intervalProblem()
        return Section {
            DatePicker("Start", selection: $draft.start, displayedComponents: [.date, .hourAndMinute])
                .environment(\.timeZone, timeZone)
            DatePicker("End", selection: $draft.end, displayedComponents: [.date, .hourAndMinute])
                .environment(\.timeZone, timeZone)

            LabeledContent("Duration") {
                // Deliberately *not* `draft.isValid`, which also requires a
                // bucket: on a new entry that would flag a perfectly good time
                // range as an error just because nothing is picked yet.
                Text(problem == nil ? DurationFormatter.compact(seconds: draft.duration) : "—")
                    .font(Theme.Typography.duration)
                    .foregroundStyle(problem == nil ? Theme.Colors.secondaryLabel : Theme.Colors.danger)
            }
        } footer: {
            if let problem {
                Text(problem)
                    .foregroundStyle(Theme.Colors.danger)
            }
        }
    }

    private var descriptionSection: some View {
        Section("Description") {
            TextField("Optional", text: $draft.description, axis: .vertical)
                .lineLimit(1 ... 3)
        }
    }

    private var tagSection: some View {
        Section {
            NavigationLink {
                TagPickerView(
                    tags: tags,
                    selection: tagSelection,
                    catalogVersion: catalogVersion,
                    manageStore: tagStore
                )
                .navigationTitle("Tags")
                .navigationBarTitleDisplayMode(.inline)
            } label: {
                LabeledContent("Tags") { TagSummary(tags: selectedTags) }
            }
        }
    }
}

#Preview("New entry") {
    EntryEditorSheet(
        mode: .create,
        draft: .newEntry(previousEnd: Date().addingTimeInterval(-5400)),
        buckets: [Bucket(id: 1, name: "Deep Work", code: "DW", color: "#22c55e", userId: 7, deleted: false)],
        tags: [Tag(id: 3, name: "focus", code: "focus", color: "#8b5cf6", userId: 7)],
        timeZone: .current,
        onSave: { _ in ActionOutcome(success: true, message: "") }
    )
}
