//
//  TagPickerView.swift
//  TimeHex
//

import SwiftUI

/// Multi-select list of the account's tags.
///
/// Selection only — creating, renaming, and deleting tags arrives with iOS M6,
/// so the footer links out to the web page that already does it.
struct TagPickerView: View {
    let tags: [Tag]
    @Binding var selection: Set<Int>
    var manageURL: URL?

    var body: some View {
        List {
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
                                .foregroundStyle(Theme.Colors.label)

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

            if let manageURL {
                Section {
                    Link("Manage tags on the web", destination: manageURL)
                        .font(.footnote)
                }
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
    var manageURL: URL?
    var onSave: ([Int]) -> Void

    @State private var selection: Set<Int>
    @Environment(\.dismiss) private var dismiss

    init(tags: [Tag], initialSelection: [Int], manageURL: URL? = nil, onSave: @escaping ([Int]) -> Void) {
        self.tags = tags
        self.initialSelection = initialSelection
        self.manageURL = manageURL
        self.onSave = onSave
        _selection = State(initialValue: Set(initialSelection))
    }

    var body: some View {
        NavigationStack {
            TagPickerView(tags: tags, selection: $selection, manageURL: manageURL)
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
                            onSave(selection.sorted())
                        }
                        .disabled(selection == Set(initialSelection))
                    }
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
                .foregroundStyle(Theme.Colors.secondaryLabel)
        } else {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 4) { chips }
                Text("\(tags.count) selected")
                    .foregroundStyle(Theme.Colors.secondaryLabel)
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
        manageURL: URL(string: "https://timehex.net/tags"),
        onSave: { _ in }
    )
}
