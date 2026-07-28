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
    var manageBucketsURL: URL?
    var manageTagsURL: URL?
    var onSave: (EntryDraft) -> Void
    var onDelete: (() -> Void)?

    @State private var draft: EntryDraft
    @State private var isConfirmingDelete = false
    @Environment(\.dismiss) private var dismiss

    init(
        mode: Mode,
        draft: EntryDraft,
        buckets: [Bucket],
        tags: [Tag],
        timeZone: TimeZone,
        manageBucketsURL: URL? = nil,
        manageTagsURL: URL? = nil,
        onSave: @escaping (EntryDraft) -> Void,
        onDelete: (() -> Void)? = nil
    ) {
        self.mode = mode
        self.buckets = buckets
        self.tags = tags
        self.timeZone = timeZone
        self.manageBucketsURL = manageBucketsURL
        self.manageTagsURL = manageTagsURL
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
                        Button("Delete entry", systemImage: "trash", role: .destructive) {
                            isConfirmingDelete = true
                        }
                        .confirmationDialog(
                            "Delete this entry?",
                            isPresented: $isConfirmingDelete,
                            titleVisibility: .visible
                        ) {
                            Button("Delete", role: .destructive) {
                                dismiss()
                                onDelete()
                            }
                        } message: {
                            Text("The time it recorded is removed from today's totals and your goals.")
                        }
                    }
                }
            }
            .navigationTitle(isCreating ? "New entry" : "Edit entry")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isCreating ? "Add" : "Save") {
                        dismiss()
                        onSave(normalized)
                    }
                    .disabled(!draft.isValid)
                }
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
                BucketPickerView(
                    buckets: buckets,
                    selectedId: draft.bucketId,
                    manageURL: manageBucketsURL,
                    onSelect: { draft.bucketId = $0 }
                )
                .navigationTitle("Bucket")
                .navigationBarTitleDisplayMode(.inline)
            } label: {
                BucketFieldLabel(bucket: selectedBucket)
            }
        }
    }

    private var timeSection: some View {
        Section {
            DatePicker("Start", selection: $draft.start, displayedComponents: [.date, .hourAndMinute])
                .environment(\.timeZone, timeZone)
            DatePicker("End", selection: $draft.end, displayedComponents: [.date, .hourAndMinute])
                .environment(\.timeZone, timeZone)

            LabeledContent("Duration") {
                Text(draft.isValid ? DurationFormatter.compact(seconds: draft.duration) : "—")
                    .font(Theme.Typography.duration)
                    .foregroundStyle(draft.isValid ? Theme.Colors.secondaryLabel : Theme.Colors.danger)
            }
        } footer: {
            if draft.start >= draft.end {
                Text("An entry has to end after it starts.")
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
                TagPickerView(tags: tags, selection: tagSelection, manageURL: manageTagsURL)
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
        onSave: { _ in }
    )
}
