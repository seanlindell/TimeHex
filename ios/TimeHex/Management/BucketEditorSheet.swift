//
//  BucketEditorSheet.swift
//  TimeHex
//

import SwiftUI

/// Create or rename a bucket.
///
/// One form for both, because `bucket/create` and `bucket/edit` take the same
/// three fields and differ only by `id`. Delete is offered here rather than
/// only as a swipe in the list, so the destructive action sits next to the
/// thing it destroys.
struct BucketEditorSheet: View {
    /// Nil when creating.
    let bucket: Bucket?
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

    init(bucket: Bucket?, onSave: @escaping (String, String, String) async -> Bool, onDelete: (() -> Void)? = nil) {
        self.bucket = bucket
        self.onSave = onSave
        self.onDelete = onDelete
        _name = State(initialValue: bucket?.name ?? "")
        _code = State(initialValue: bucket?.code ?? "")
        // A new bucket starts on a random color rather than black, which is
        // what an unset color well would show and what nobody wants to keep.
        // So does a stored color too malformed to show (a legacy 5-digit hex).
        let editableColor = bucket.flatMap { Color(hex: $0.color) == nil ? nil : $0.color } ?? Color.randomBucketHex()
        _openedColorHex = State(initialValue: editableColor)
        _colorHex = State(initialValue: editableColor)
    }

    /// An untouched color goes back as stored, so the store sees it as
    /// unchanged and leaves it out (#316): saving a rename doesn't repaint a
    /// bucket whose legacy color the form had to stand in for, nor undo a color
    /// changed on another device meanwhile. The web form does the same.
    private var savedColorHex: String {
        colorHex == openedColorHex ? bucket?.color ?? colorHex : colorHex
    }

    private var trimmedName: String {
        name.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var trimmedCode: String {
        code.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var isValid: Bool {
        !trimmedName.isEmpty && trimmedName.unicodeScalars.count <= 255 && CodeRules.isValid(trimmedCode, original: bucket?.code)
    }

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    BucketTile(
                        code: trimmedCode.isEmpty ? "—" : trimmedCode,
                        name: trimmedName.isEmpty ? "New bucket" : trimmedName,
                        colorHex: colorHex,
                        // The row it stands in clips to about this.
                        radius: 26
                    )
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Text("Preview"))
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)

                IdentityFields(namePrompt: "Bucket name", originalCode: bucket?.code, name: $name, code: $code, colorHex: $colorHex)

                if let onDelete {
                    Section {
                        DeleteButton(
                            title: "Delete Bucket",
                            confirmationTitle: "Delete this bucket?",
                            message: """
                            Entries already logged against it are kept and still count toward your goals, \
                            but you won't be able to start new timers in it. You can restore it later.
                            """
                        ) {
                            dismiss()
                            onDelete()
                        }
                    }
                }
            }
            .disabled(isSaving)
            .navigationTitle(bucket == nil ? "New bucket" : "Edit bucket")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isSaving ? "Close" : "Cancel") { dismiss() }
                }
                if isSaving {
                    ToolbarItem(placement: .principal) { ProgressView("Saving…") }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(bucket == nil ? "Add" : "Save") {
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

#Preview("New bucket") {
    BucketEditorSheet(bucket: nil, onSave: { _, _, _ in true })
}

#Preview("Edit bucket") {
    BucketEditorSheet(
        bucket: Bucket(id: 1, name: "Deep Work", code: "DW", color: "#22c55e", userId: 7, deleted: false),
        onSave: { _, _, _ in true },
        onDelete: {}
    )
}
