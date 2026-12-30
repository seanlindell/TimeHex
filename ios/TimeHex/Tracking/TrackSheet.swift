//
//  TrackSheet.swift
//  TimeHex
//

import SwiftUI

/// Everything the Track tab can present modally.
///
/// One enum driving one `.sheet(item:)` rather than a boolean per sheet: on iOS
/// only one sheet can be up at a time, and separate flags let two of them be
/// "true" at once, which silently drops the second.
enum TrackSheet: Identifiable {
    // Adjust, Split and the tag picker carry the flow as it was drawn when the
    // user tapped, so what they choose is sent for that timer, never for one a
    // refresh has brought in meanwhile. Start and Switch act on whatever is
    // running, so they carry nothing.

    /// Pick a bucket and start tracking in it.
    case startFlow
    /// Pick a bucket to move to — banks the running flow as an entry first.
    case switchFlow
    /// Rewrite the running flow in place, keeping its elapsed time.
    case adjustFlow(CurrentFlow)
    case splitFlow(CurrentFlow)
    case flowTags(CurrentFlow)
    case newEntry
    case editEntry(Entry)
    case splitEntry(Entry)

    var id: String {
        switch self {
        case .startFlow: "startFlow"
        case .switchFlow: "switchFlow"
        case .adjustFlow: "adjustFlow"
        case .splitFlow: "splitFlow"
        case .flowTags: "flowTags"
        case .newEntry: "newEntry"
        case let .editEntry(entry): "editEntry-\(entry.id)"
        case let .splitEntry(entry): "splitEntry-\(entry.id)"
        }
    }
}

extension TrackView {
    @ViewBuilder
    func sheetContent(for sheet: TrackSheet) -> some View {
        switch sheet {
        case .startFlow:
            // Both go through `flow/new`: with nothing running it starts a
            // flow, and with one running the server banks it as an entry first.
            bucketPicker(title: "Start tracking")

        case .switchFlow:
            bucketPicker(title: "Switch bucket")

        case let .adjustFlow(shown):
            adjustFlowSheet(shown)

        case let .splitFlow(shown):
            splitFlowSheet(shown)

        case let .flowTags(shown):
            flowTagsSheet(shown)

        case .newEntry:
            entryEditor(mode: .create, draft: .newEntry(previousEnd: store.lastEntryEnd), entry: nil)

        case let .editEntry(entry):
            entryEditor(mode: .edit, draft: EntryDraft(entry: entry), entry: entry)

        case let .splitEntry(entry):
            SplitEntrySheet(entry: entry, timeZone: timeZoneStore.timeZone) { splitPoint in
                Task { await store.splitEntry(id: entry.id, at: splitPoint) }
            }
        }
    }

    private func bucketPicker(title: String) -> some View {
        BucketPickerSheet(
            title: title,
            buckets: store.orderedBuckets,
            selectedId: store.flow.timeBucketId,
            manageStore: bucketStore,
            onSelect: { bucketId in
                Task { await store.startFlow(bucketId: bucketId) }
            }
        )
        .task { await store.ensureCatalogLoaded() }
    }

    private func adjustFlowSheet(_ shown: CurrentFlow) -> some View {
        AdjustFlowSheet(
            flow: shown,
            buckets: store.orderedBuckets,
            tags: store.tags,
            catalogVersion: store.catalogVersion,
            bucketStore: bucketStore,
            tagStore: tagStore,
            onSave: { bucketId, description, tagIds, observed in
                Task {
                    await store.adjustFlow(bucketId: bucketId, description: description, tagIds: tagIds, observed: observed)
                }
            }
        )
        .task { await store.ensureCatalogLoaded() }
    }

    private func splitFlowSheet(_ shown: CurrentFlow) -> some View {
        SplitFlowSheet(
            flow: shown,
            buckets: store.orderedBuckets,
            timeZone: timeZoneStore.timeZone,
            bucketStore: bucketStore,
            onSplit: { splitPoint, bucketId, description, observed in
                Task {
                    await store.splitFlow(at: splitPoint, bucketId: bucketId, description: description, observed: observed)
                }
            }
        )
        .task { await store.ensureCatalogLoaded() }
    }

    private func flowTagsSheet(_ shown: CurrentFlow) -> some View {
        TagPickerSheet(
            tags: store.tags,
            initialSelection: shown.tags,
            catalogVersion: store.catalogVersion,
            manageStore: tagStore,
            onSave: { tagIds, baselineTagIds in
                var observed = shown
                observed.tags = baselineTagIds
                Task { await store.setFlowTags(tagIds, observed: observed) }
            }
        )
        .task { await store.ensureCatalogLoaded() }
    }

    /// `entry` is nil when adding, which is also what decides whether the form
    /// offers Delete.
    private func entryEditor(mode: EntryEditorSheet.Mode, draft: EntryDraft, entry: Entry?) -> some View {
        EntryEditorSheet(
            mode: mode,
            draft: draft,
            buckets: store.orderedBuckets,
            tags: store.tags,
            timeZone: timeZoneStore.timeZone,
            catalogVersion: store.catalogVersion,
            bucketStore: bucketStore,
            tagStore: tagStore,
            onSave: { draft in
                if let entry {
                    await store.updateEntry(entry, to: draft)
                } else {
                    await store.createEntry(draft)
                }
            },
            onDelete: entry.map { entry in
                { await store.deleteEntry(id: entry.id) }
            }
        )
        .task { await store.ensureCatalogLoaded() }
    }
}
