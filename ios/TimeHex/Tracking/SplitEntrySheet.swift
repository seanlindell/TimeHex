//
//  SplitEntrySheet.swift
//  TimeHex
//

import SwiftUI

/// Cuts one entry into two that meet at a chosen moment.
///
/// Only the split point is editable. `entry/split` copies the original's
/// bucket, description, and tags onto **both** halves and ignores the per-half
/// bucket fields whenever the entry already has a bucket
/// (`EntryService.splitEntry` reads `entry.time_bucket_id ?? input.…`), so
/// offering per-half pickers here would show a choice the server discards. Edit
/// either half afterwards instead.
struct SplitEntrySheet: View {
    let entry: Entry
    let timeZone: TimeZone
    var onSplit: (Date) -> Void

    @State private var splitPoint: Date
    @Environment(\.dismiss) private var dismiss

    init(entry: Entry, timeZone: TimeZone, onSplit: @escaping (Date) -> Void) {
        self.entry = entry
        self.timeZone = timeZone
        self.onSplit = onSplit
        _splitPoint = State(initialValue: entry.startDate.addingTimeInterval(entry.duration / 2))
    }

    private var isValid: Bool {
        splitPoint > entry.startDate && splitPoint < entry.endDate
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker(
                        "Split at",
                        selection: $splitPoint,
                        in: entry.startDate ... entry.endDate,
                        displayedComponents: [.date, .hourAndMinute]
                    )
                    .environment(\.timeZone, timeZone)
                } footer: {
                    Text(summary)
                }
            }
            .navigationTitle("Split entry")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Split") {
                        dismiss()
                        onSplit(splitPoint)
                    }
                    .disabled(!isValid)
                }
            }
        }
    }

    private var summary: String {
        guard isValid else {
            return "Pick a moment inside the entry."
        }

        let first = splitPoint.timeIntervalSince(entry.startDate)
        let second = entry.endDate.timeIntervalSince(splitPoint)
        return "Becomes \(DurationFormatter.compact(seconds: first)) + "
            + "\(DurationFormatter.compact(seconds: second)), both in \(entry.timeBucketName ?? "the same bucket")."
    }
}
