//
//  AdjustFlowSheet.swift
//  TimeHex
//

import SwiftUI

/// Corrects the running flow without banking its elapsed time.
///
/// This is `flow/replace`: the timer keeps running from the same start, and
/// nothing is written to today's entries. It's the "I started this in the wrong
/// bucket" fix, as opposed to Switch, which ends the current block and begins a
/// new one.
struct AdjustFlowSheet: View {
    let flow: CurrentFlow
    let buckets: [Bucket]
    let tags: [Tag]
    var catalogVersion: Int = 0
    var bucketStore: BucketManagementStore?
    var tagStore: TagManagementStore?
    /// `observed` is the flow the sheet opened on, which the edit is meant for.
    var onSave: (_ bucketId: Int, _ description: String, _ tagIds: [Int], _ observed: CurrentFlow) -> Void

    /// Kept from opening: `flow` follows the store when it refreshes, but the
    /// draft below was made for this one.
    @State private var observed: CurrentFlow
    @State private var bucketId: Int?
    @State private var description: String
    @State private var selectedTagIds: Set<Int>
    @Environment(\.dismiss) private var dismiss

    init(
        flow: CurrentFlow,
        buckets: [Bucket],
        tags: [Tag],
        catalogVersion: Int = 0,
        bucketStore: BucketManagementStore? = nil,
        tagStore: TagManagementStore? = nil,
        onSave: @escaping (_ bucketId: Int, _ description: String, _ tagIds: [Int], _ observed: CurrentFlow) -> Void
    ) {
        self.flow = flow
        self.buckets = buckets
        self.tags = tags
        self.catalogVersion = catalogVersion
        self.bucketStore = bucketStore
        self.tagStore = tagStore
        self.onSave = onSave
        _observed = State(initialValue: flow)
        _bucketId = State(initialValue: flow.timeBucketId)
        _description = State(initialValue: flow.description ?? "")
        _selectedTagIds = State(initialValue: Set(flow.tags))
    }

    private var selectedBucket: Bucket? {
        buckets.first { $0.id == bucketId }
    }

    private var selectedTags: [Tag] {
        tags.filter { selectedTagIds.contains($0.id) }
    }

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section(heading: "Bucket") {
                    NavigationLink {
                        BucketPickerDestination(
                            buckets: buckets,
                            selectedId: bucketId,
                            manageStore: bucketStore,
                            onSelect: { bucketId = $0 }
                        )
                    } label: {
                        BucketFieldLabel(bucket: selectedBucket)
                    }
                }

                Section(heading: "Description") {
                    TextField("What are you working on?", text: $description, axis: .vertical)
                        .lineLimit(1 ... 3)
                }

                Section {
                    NavigationLink {
                        TagPickerView(
                            tags: tags,
                            selection: $selectedTagIds,
                            catalogVersion: catalogVersion,
                            manageStore: tagStore
                        )
                        .navigationTitle("Tags")
                        .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        LabeledContent("Tags") { TagSummary(tags: selectedTags) }
                    }
                } footer: {
                    SectionFooter {
                        Text("The timer keeps running from where it started — nothing is saved to today's entries.")
                    }
                }
            }
            .navigationTitle("Adjust timer")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        guard let bucketId else { return }
                        dismiss()
                        onSave(
                            bucketId,
                            description.trimmingCharacters(in: .whitespacesAndNewlines),
                            selectedTagIds.sorted(),
                            observed
                        )
                    }
                    .disabled(bucketId == nil)
                }
            }
        }
        .onChange(of: catalogVersion) { _, newVersion in
            let pruned = TagPickerView.prunedSelection(selectedTagIds, available: tags, catalogVersion: newVersion)
            if pruned != selectedTagIds {
                selectedTagIds = pruned
            }
            observed = observed.pruningTags(available: tags, catalogVersion: newVersion)
        }
    }
}

/// Shared label for a "which bucket" form row.
struct BucketFieldLabel: View {
    let bucket: Bucket?

    var body: some View {
        LabeledContent("Bucket") {
            if let bucket {
                HStack(spacing: 8) {
                    BucketChip(code: bucket.code, colorHex: bucket.color, size: .compact)
                    Text(bucket.name)
                        .foregroundStyle(Theme.Colors.muted)
                }
            } else {
                Text("Choose")
                    .foregroundStyle(Theme.Colors.muted)
            }
        }
    }
}
