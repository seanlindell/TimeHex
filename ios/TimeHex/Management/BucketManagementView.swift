//
//  BucketManagementView.swift
//  TimeHex
//

import SwiftUI

/// The whole bucket lifecycle on one screen: the active list, and the deleted
/// ones underneath waiting to be restored or erased.
///
/// Replaces the "Manage buckets on the web" link the pickers used to carry.
struct BucketManagementView: View {
    let store: BucketManagementStore

    @State private var editing: BucketEditorTarget?
    @State private var pendingErase: Bucket?

    var body: some View {
        ThemedList {
            if store.isOffline || store.loadError != nil {
                Section { statusBanner }
                    .listRowBackground(Color.clear)
            }

            activeSection

            if !store.deleted.isEmpty {
                deletedSection
            }
        }
        .navigationTitle("Buckets")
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
        .confirmationDialog(
            "Permanently delete this bucket?",
            isPresented: eraseConfirmationBinding,
            titleVisibility: .visible,
            presenting: pendingErase
        ) { bucket in
            Button("Delete Forever", role: .destructive) {
                Task { await store.permanentlyDelete(id: bucket.id) }
            }
        } message: { bucket in
            Text(eraseWarning(for: bucket))
        }
    }

    // MARK: - Sections

    @ViewBuilder
    private var statusBanner: some View {
        if store.isOffline {
            OfflineBanner(hasCachedData: store.hasLoaded)
        } else if let error = store.loadError {
            LoadErrorBanner(error: error) { await store.load() }
        }
    }

    private var activeSection: some View {
        Section {
            if store.active.isEmpty, store.hasLoaded || store.loadError == nil {
                Text(store.hasLoaded ? "No buckets yet. Add one to start tracking." : "Loading…")
                    .foregroundStyle(Theme.Colors.muted)
            } else {
                ForEach(store.active) { bucket in
                    Button {
                        editing = .existing(bucket)
                    } label: {
                        BucketManagementRow(bucket: bucket)
                    }
                    .buttonStyle(.plain)
                    .swipeActions(edge: .trailing) {
                        Button("Delete", systemImage: "trash", role: .destructive) {
                            Task { await store.delete(id: bucket.id) }
                        }
                        .tint(Theme.Colors.error)
                    }
                    .disabled(!store.canEdit)
                }
            }
        } header: {
            Text("Buckets")
        } footer: {
            SectionFooter {
                Text("A bucket is a category you track time against. Deleting one keeps its entries.")
            }
        }
    }

    private var deletedSection: some View {
        Section {
            ForEach(store.deleted) { bucket in
                HStack {
                    BucketManagementRow(bucket: bucket)
                        .opacity(0.6)

                    Button("Restore", systemImage: "arrow.uturn.left") {
                        Task { await store.restore(id: bucket.id) }
                    }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.themed(.quiet))

                    Button("Delete Forever", systemImage: "trash", role: .destructive) {
                        Task {
                            if await store.prepareErase(id: bucket.id) {
                                pendingErase = bucket
                            }
                        }
                    }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.themed(.quietDanger))
                }
                .disabled(!store.canEdit)
            }
        } header: {
            Text("Deleted")
        } footer: {
            SectionFooter {
                Text("Deleted buckets keep their entries. Restore one to use it again, or delete it forever to erase both.")
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            if store.isMutating {
                ProgressView()
            } else {
                Button("New bucket", systemImage: "plus") {
                    editing = .new
                }
                .disabled(!store.canEdit)
            }
        }
    }

    // MARK: - Pieces

    @ViewBuilder
    private func editor(for target: BucketEditorTarget) -> some View {
        switch target {
        case .new:
            BucketEditorSheet(bucket: nil) { name, code, colorHex in
                await store.create(name: name, code: code, colorHex: colorHex)
            }
        case let .existing(bucket):
            BucketEditorSheet(
                bucket: bucket,
                onSave: { name, code, colorHex in
                    await store.update(bucket, name: name, code: code, colorHex: colorHex)
                },
                onDelete: { Task { await store.delete(id: bucket.id) } }
            )
        }
    }

    private func eraseWarning(for bucket: Bucket) -> String {
        let impact = store.deleteImpacts[bucket.id] ?? BucketDeleteImpact(entryCount: 0)
        return Self.eraseWarning(for: bucket, impact: impact)
    }

    static func eraseWarning(for bucket: Bucket, impact: BucketDeleteImpact) -> String {
        let count = impact.entryCount
        let entries = count == 1 ? "1 entry" : "\(count) entries"
        // As the web says it: the running timer's time is lost, not saved as an entry.
        let timer = impact.hasRunningTimer
            ? "A timer is running on \(bucket.name). It will be deleted without saving an entry. "
            : ""
        return """
        This cannot be undone. \(timer)\(entries) logged against \(bucket.name) will be deleted too, \
        along with the goals' links to it, and your day totals will be recalculated.
        """
    }

    private var eraseConfirmationBinding: Binding<Bool> {
        Binding(
            get: { pendingErase != nil },
            set: {
                if !$0 {
                    pendingErase = nil
                }
            }
        )
    }
}

/// Which bucket the editor sheet is open on, if any.
enum BucketEditorTarget: Identifiable {
    case new
    case existing(Bucket)

    var id: Int {
        switch self {
        case .new: 0
        case let .existing(bucket): bucket.id
        }
    }
}

/// One bucket as a list row: its chip, its name, and nothing else — the code
/// and color are the only things that distinguish two buckets at a glance.
struct BucketManagementRow: View {
    let bucket: Bucket

    var body: some View {
        HStack(spacing: Theme.Metrics.rowSpacing) {
            ChipColumn(code: bucket.code, colorHex: bucket.color)

            Text(bucket.name)
                .foregroundStyle(Theme.Colors.highlighted)
                .lineLimit(1)

            Spacer(minLength: 8)
        }
        .contentShape(Rectangle())
    }
}
