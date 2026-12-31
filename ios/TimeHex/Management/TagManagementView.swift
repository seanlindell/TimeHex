//
//  TagManagementView.swift
//  TimeHex
//

import SwiftUI

/// Create, rename, and delete tags.
///
/// Replaces the "Manage tags on the web" link the tag picker used to carry.
struct TagManagementView: View {
    let store: TagManagementStore

    @State private var editing: TagEditorTarget?
    /// As wide as the widest four-letter code, so the names line up.
    @ScaledMetric(relativeTo: .caption) private var chipWidth: CGFloat = 50

    var body: some View {
        ThemedList {
            if store.isOffline || store.loadError != nil {
                Section { statusBanner }
                    .listRowBackground(Color.clear)
            }

            tagSection
        }
        .navigationTitle("Tags")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbarContent }
        .refreshable { await store.load() }
        .task { await store.load() }
        .sheet(item: $editing) { target in
            editor(for: target)
                .alert("Couldn't save", isPresented: store.actionErrorBinding(when: editing != nil)) {
                    Button("OK", role: .cancel) {}
                } message: {
                    Text(store.actionError ?? "")
                }
        }
        .alert("Couldn't do that", isPresented: store.actionErrorBinding(when: editing == nil)) {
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

    private var tagSection: some View {
        Section {
            if store.tags.isEmpty, store.hasLoaded || store.loadError == nil {
                Text(store.hasLoaded ? "No tags yet." : "Loading…")
                    .foregroundStyle(Theme.Colors.muted)
            } else {
                ForEach(store.tags) { tag in
                    Button {
                        editing = .existing(tag)
                    } label: {
                        HStack(spacing: Theme.Metrics.rowSpacing) {
                            TagChip(code: tag.code, colorHex: tag.color)
                                .frame(minWidth: chipWidth, alignment: .leading)
                            Text(tag.name)
                                .foregroundStyle(Theme.Colors.highlighted)
                                .lineLimit(1)
                            Spacer(minLength: 8)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(!store.canEdit)
                }
            }
        } footer: {
            SectionFooter {
                Text("""
                Tags add a second dimension to an entry — what you were doing, on top of which bucket it counts toward. \
                Deleting one removes it from every entry it was on.
                """)
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            if store.isMutating {
                ProgressView()
            } else {
                Button("New tag", systemImage: "plus") {
                    editing = .new
                }
                .disabled(!store.canEdit)
            }
        }
    }

    @ViewBuilder
    private func editor(for target: TagEditorTarget) -> some View {
        switch target {
        case .new:
            TagEditorSheet(tag: nil) { name, code, colorHex in
                await store.create(name: name, code: code, colorHex: colorHex)
            }
        case let .existing(tag):
            TagEditorSheet(
                tag: tag,
                onSave: { name, code, colorHex in
                    await store.update(tag, name: name, code: code, colorHex: colorHex)
                },
                onDelete: { Task { await store.delete(id: tag.id) } }
            )
        }
    }
}

/// Which tag the editor sheet is open on, if any.
enum TagEditorTarget: Identifiable {
    case new
    case existing(Tag)

    var id: Int {
        switch self {
        case .new: 0
        case let .existing(tag): tag.id
        }
    }
}

/// Create or rename a tag. Same three fields as a bucket, minus the soft-delete
/// story — a deleted tag is gone.
struct TagEditorSheet: View {
    let tag: Tag?
    var onSave: (String, String, String) async -> Bool
    var onDelete: (() -> Void)?

    @State private var isSaving = false
    @State private var name: String
    @State private var code: String
    @State private var colorHex: String
    /// The color the form opened on, which differs from the stored one only
    /// when that couldn't be shown and a random one stood in for it. State, so
    /// a re-created view keeps the first one rather than drawing another.
    @State private var openedColorHex: String
    @Environment(\.dismiss) private var dismiss

    init(tag: Tag?, onSave: @escaping (String, String, String) async -> Bool, onDelete: (() -> Void)? = nil) {
        self.tag = tag
        self.onSave = onSave
        self.onDelete = onDelete
        _name = State(initialValue: tag?.name ?? "")
        _code = State(initialValue: tag?.code ?? "")
        // A new tag starts on a random color rather than black, which is
        // what an unset color well would show and what nobody wants to keep.
        // So does a stored color too malformed to show (a legacy 5-digit hex).
        let editableColor = tag.flatMap { Color(hex: $0.color) == nil ? nil : $0.color } ?? Color.randomBucketHex()
        _openedColorHex = State(initialValue: editableColor)
        _colorHex = State(initialValue: editableColor)
    }

    /// An untouched color goes back as stored, so the store sees it as
    /// unchanged and leaves it out (#316): saving a rename doesn't repaint a
    /// tag whose legacy color the form had to stand in for, nor undo a color
    /// changed on another device meanwhile. The web form does the same.
    private var savedColorHex: String {
        colorHex == openedColorHex ? tag?.color ?? colorHex : colorHex
    }

    private var trimmedName: String {
        name.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var trimmedCode: String {
        code.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var isValid: Bool {
        !trimmedName.isEmpty && trimmedName.unicodeScalars.count <= 255 && CodeRules.isValid(trimmedCode, original: tag?.code)
    }

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    TagChip(code: trimmedCode.isEmpty ? "—" : trimmedCode, colorHex: colorHex)
                        .scaleEffect(1.6)
                        .frame(maxWidth: .infinity, minHeight: 56)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(Text("Preview"))
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)

                IdentityFields(namePrompt: "Tag name", originalCode: tag?.code, name: $name, code: $code, colorHex: $colorHex)

                if let onDelete {
                    Section {
                        DeleteButton(
                            title: "Delete Tag",
                            confirmationTitle: "Delete this tag?",
                            message: "It is removed from every entry and flow it was attached to. This cannot be undone."
                        ) {
                            dismiss()
                            onDelete()
                        }
                    }
                }
            }
            .disabled(isSaving)
            .navigationTitle(tag == nil ? "New tag" : "Edit tag")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isSaving ? "Close" : "Cancel") { dismiss() }
                }
                if isSaving {
                    ToolbarItem(placement: .principal) { ProgressView("Saving…") }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(tag == nil ? "Add" : "Save") {
                        isSaving = true
                        Task {
                            if await onSave(trimmedName, trimmedCode, savedColorHex) {
                                dismiss()
                            }
                            isSaving = false
                        }
                    }
                    .disabled(!isValid || isSaving)
                }
            }
        }
        .interactiveDismissDisabled(isSaving)
    }
}

#Preview("Tags") {
    NavigationStack {
        TagEditorSheet(tag: Tag(id: 3, name: "focus", code: "FOCU", color: "#8b5cf6", userId: 7), onSave: { _, _, _ in true }, onDelete: {})
    }
}
