//
//  SplitEntrySheet.swift
//  TimeHex
//

import SwiftUI

/// Cuts one entry into two that meet at a chosen moment.
///
/// Only the split point is editable: both halves inherit the original's bucket,
/// description, and tags, and editing one afterwards is how you change it.
///
/// That was originally forced — `entry/split` discarded per-half buckets when
/// the entry already had one, so offering pickers would have shown a choice the
/// server threw away. #110 fixed the precedence, so per-half pickers are now
/// possible; they're left out here to keep the sheet to one decision.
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
            ThemedForm {
                Section {
                    DatePicker(
                        "Split at",
                        selection: $splitPoint,
                        in: entry.startDate ... entry.endDate,
                        displayedComponents: [.date, .hourAndMinute]
                    )
                    .environment(\.timeZone, timeZone)
                } footer: {
                    SectionFooter {
                        Text(summary)
                    }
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
