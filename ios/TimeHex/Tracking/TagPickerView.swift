//
//  TagPickerView.swift
//  TimeHex
//

import SwiftUI

/// Multi-select list of the account's tags.
///
/// Selection is the job; the footer pushes tag management for the times the tag
/// you want doesn't exist yet.
struct TagPickerView: View {
    let tags: [Tag]
    @Binding var selection: Set<Int>
    /// Incremented by `TrackingStore` on each completed catalog load; 0 means
    /// still loading. Pruning runs only when this advances past 0.
    var catalogVersion: Int = 0
    /// Supplied wherever the picker sits inside a navigation stack.
    var manageStore: TagManagementStore?

    /// Drops ids that no longer exist in `tags` once a fresh catalog has
    /// loaded (`catalogVersion > 0`). Never prunes while `catalogVersion == 0`,
    /// so an empty, still-loading catalog cannot wipe a draft's selection.
    static func prunedSelection(_ selection: Set<Int>, available tags: [Tag], catalogVersion: Int) -> Set<Int> {
        guard catalogVersion > 0 else { return selection }
        let validIds = Set(tags.map(\.id))
        return selection.intersection(validIds)
    }

    var body: some View {
        ThemedList {
            if tags.isEmpty {
                emptyState
            } else {
                ForEach(tags) { tag in
                    Button {
                        toggle(tag.id)
                    } label: {
                        HStack(spacing: Theme.Metrics.rowSpacing) {
                            TagChip(code: tag.code, colorHex: tag.color)

                            Text(tag.name)
                                .foregroundStyle(Theme.Colors.highlighted)

                            Spacer(minLength: 8)

                            if selection.contains(tag.id) {
                                Image(systemName: "checkmark")
                                    .foregroundStyle(Theme.Colors.primary)
                            }
                        }
                    }
                    .accessibilityAddTraits(selection.contains(tag.id) ? [.isButton, .isSelected] : .isButton)
                }
            }

            if let manageStore {
                Section {
                    NavigationLink("Manage tags") {
                        TagManagementView(store: manageStore)
                    }
                    .font(Theme.Typography.footnote)
                }
            }
        }
        .onChange(of: catalogVersion) { _, newVersion in
            let pruned = Self.prunedSelection(selection, available: tags, catalogVersion: newVersion)
            if pruned != selection {
                selection = pruned
            }
        }
    }

    private var emptyState: some View {
        ContentUnavailableView {
            Label("No tags yet", systemImage: "tag")
        } description: {
            Text("Tags add a second dimension to an entry — what you were doing, on top of which bucket it counts toward.")
        }
    }

    private func toggle(_ tagId: Int) {
        if selection.contains(tagId) {
            selection.remove(tagId)
        } else {
            selection.insert(tagId)
        }
    }
}

/// `TagPickerView` presented on its own, for editing the running flow's tags.
///
/// Edits a local copy and only reports back on Save, so a cancelled sheet can't
/// leave the flow half-retagged — each change would otherwise be its own
/// non-undoable request.
struct TagPickerSheet: View {
    let tags: [Tag]
    let initialSelection: [Int]
    var catalogVersion: Int = 0
    var manageStore: TagManagementStore?
    /// Receives both the desired tag ids and the pruned baseline (what the flow
    /// had when the sheet opened, minus tags deleted from the catalog meanwhile).
    var onSave: (_ tagIds: [Int], _ baselineTagIds: [Int]) -> Void

    @State private var selection: Set<Int>
    @State private var baselineSelection: Set<Int>
    @Environment(\.dismiss) private var dismiss

    init(
        tags: [Tag],
        initialSelection: [Int],
        catalogVersion: Int = 0,
        manageStore: TagManagementStore? = nil,
        onSave: @escaping (_ tagIds: [Int], _ baselineTagIds: [Int]) -> Void
    ) {
        self.tags = tags
        self.initialSelection = initialSelection
        self.catalogVersion = catalogVersion
        self.manageStore = manageStore
        self.onSave = onSave
        _selection = State(initialValue: Set(initialSelection))
        _baselineSelection = State(initialValue: Set(initialSelection))
    }

    var body: some View {
        NavigationStack {
            TagPickerView(tags: tags, selection: $selection, catalogVersion: catalogVersion, manageStore: manageStore)
                .navigationTitle("Tags")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            dismiss()
                            // Sorted so the request body is stable and easy to
                            // read in a proxy or a test.
                            onSave(selection.sorted(), baselineSelection.sorted())
                        }
                        .disabled(selection == baselineSelection)
                    }
                }
        }
        .onChange(of: catalogVersion) { _, newVersion in
            let pruned = TagPickerView.prunedSelection(selection, available: tags, catalogVersion: newVersion)
            if pruned != selection {
                selection = pruned
            }
            let prunedBaseline = TagPickerView.prunedSelection(
                baselineSelection,
                available: tags,
                catalogVersion: newVersion
            )
            if prunedBaseline != baselineSelection {
                baselineSelection = prunedBaseline
            }
        }
    }
}

/// The selected tags, laid out for a form row.
struct TagSummary: View {
    let tags: [Tag]

    var body: some View {
        if tags.isEmpty {
            Text("None")
                .foregroundStyle(Theme.Colors.muted)
        } else {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 4) { chips }
                Text("\(tags.count) selected")
                    .foregroundStyle(Theme.Colors.muted)
            }
        }
    }

    private var chips: some View {
        ForEach(tags) { tag in
            TagChip(code: tag.code, colorHex: tag.color)
        }
    }
}

#Preview("Tag picker") {
    TagPickerSheet(
        tags: [
            Tag(id: 3, name: "focus", code: "focus", color: "#8b5cf6", userId: 7),
            Tag(id: 4, name: "urgent", code: "urgent", color: "#ef4444", userId: 7),
        ],
        initialSelection: [3],
        onSave: { _, _ in }
    )
}
