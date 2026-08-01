//
//  BucketPickerView.swift
//  TimeHex
//

import SwiftUI

/// Grid of buckets to start or assign time to.
///
/// A grid rather than a list because picking a bucket is the app's most
/// repeated action and the codes are recognizable at a glance — the same reason
/// the web shows coloured blocks. `buckets` arrives pre-ordered (recents first,
/// see `BucketOrdering`), so this view never re-sorts it.
struct BucketPickerView: View {
    let buckets: [Bucket]
    /// Drawn with a checkmark, for the pickers that are editing an assignment
    /// rather than starting something new.
    var selectedId: Int?
    /// Supplied wherever the picker sits inside a navigation stack, so the
    /// footer can push bucket management instead of sending the user to the web.
    var manageStore: BucketManagementStore?
    var onSelect: (Int) -> Void

    @State private var query = ""

    private let columns = [GridItem(.adaptive(minimum: 108), spacing: Theme.Metrics.rowSpacing)]

    private var matches: [Bucket] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return buckets }

        return buckets.filter {
            $0.name.localizedCaseInsensitiveContains(trimmed)
                || $0.code.localizedCaseInsensitiveContains(trimmed)
        }
    }

    var body: some View {
        ScrollView {
            if buckets.isEmpty {
                emptyState
            } else {
                LazyVGrid(columns: columns, spacing: Theme.Metrics.rowSpacing) {
                    ForEach(matches) { bucket in
                        BucketTile(
                            bucket: bucket,
                            isSelected: bucket.id == selectedId,
                            action: { onSelect(bucket.id) }
                        )
                    }
                }
                .padding(Theme.Metrics.contentPadding)

                if matches.isEmpty {
                    ContentUnavailableView.search(text: query)
                }
            }

            if let manageStore {
                NavigationLink("Manage buckets") {
                    BucketManagementView(store: manageStore)
                }
                .font(.footnote)
                .padding(.bottom, Theme.Metrics.contentPadding)
            }
        }
        .searchable(text: $query, prompt: "Find a bucket")
        .background(Theme.Colors.background)
    }

    private var emptyState: some View {
        ContentUnavailableView {
            Label("No buckets yet", systemImage: "square.grid.2x2")
        } description: {
            Text("Buckets are the categories you track time against.")
        } actions: {
            if let manageStore {
                NavigationLink("Add a bucket") {
                    BucketManagementView(store: manageStore)
                }
            }
        }
        .padding(.top, 40)
    }
}

/// One tappable bucket, sized so a whole palette fits on one screen.
private struct BucketTile: View {
    let bucket: Bucket
    let isSelected: Bool
    let action: () -> Void

    private var color: Color {
        .bucket(bucket.color)
    }

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                HStack(spacing: 4) {
                    Text(bucket.code)
                        .font(Theme.Typography.code)
                        .foregroundStyle(color)
                        .lineLimit(1)

                    if isSelected {
                        Image(systemName: "checkmark")
                            .font(.footnote.weight(.bold))
                            .foregroundStyle(color)
                    }
                }

                Text(bucket.name)
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.secondaryLabel)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, minHeight: 76)
            .padding(.vertical, 10)
            .padding(.horizontal, 6)
            .background(color.opacity(0.13), in: RoundedRectangle(cornerRadius: Theme.Metrics.cornerRadius))
            .overlay(
                RoundedRectangle(cornerRadius: Theme.Metrics.cornerRadius)
                    .strokeBorder(color.opacity(isSelected ? 0.9 : 0.35), lineWidth: isSelected ? 2 : 1)
            )
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("\(bucket.name), \(bucket.code)"))
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
    }
}

/// `BucketPickerView` as a pushed destination, for the "which bucket" row in a
/// form.
///
/// Choosing pops back to the form on its own. Without that, the picker sets its
/// checkmark and just sits there, which reads as nothing having happened — and
/// it would behave differently from `BucketPickerSheet`, where a tap both
/// chooses and dismisses.
struct BucketPickerDestination: View {
    let buckets: [Bucket]
    var selectedId: Int?
    var manageStore: BucketManagementStore?
    var onSelect: (Int) -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        BucketPickerView(
            buckets: buckets,
            selectedId: selectedId,
            manageStore: manageStore,
            onSelect: { bucketId in
                onSelect(bucketId)
                dismiss()
            }
        )
        .navigationTitle("Bucket")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// `BucketPickerView` presented on its own, for the one-tap-to-open,
/// one-tap-to-choose path off the home screen.
struct BucketPickerSheet: View {
    let title: String
    let buckets: [Bucket]
    var selectedId: Int?
    var manageStore: BucketManagementStore?
    var onSelect: (Int) -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            BucketPickerView(
                buckets: buckets,
                selectedId: selectedId,
                manageStore: manageStore,
                onSelect: { bucketId in
                    dismiss()
                    onSelect(bucketId)
                }
            )
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }
}

#Preview("Bucket picker") {
    BucketPickerSheet(
        title: "Start tracking",
        buckets: [
            Bucket(id: 1, name: "Deep Work", code: "DW", color: "#22c55e", userId: 7, deleted: false),
            Bucket(id: 2, name: "Meetings", code: "MTG", color: "#3b82f6", userId: 7, deleted: false),
            Bucket(id: 3, name: "Admin", code: "ADM", color: "#a3f2c", userId: 7, deleted: false),
        ],
        onSelect: { _ in }
    )
}
