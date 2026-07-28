//
//  SplitFlowSheet.swift
//  TimeHex
//

import SwiftUI

/// Banks the running flow up to a chosen moment and keeps tracking from there.
///
/// The common case is realizing you changed task a while ago: the split point
/// goes back to when that happened, the time before it is saved as an entry in
/// the old bucket, and the timer carries on — optionally in a new one. Unlike
/// Switch, the flow's tags stay on the flow as well as being copied to the
/// saved entry.
struct SplitFlowSheet: View {
    let flow: CurrentFlow
    let buckets: [Bucket]
    let timeZone: TimeZone
    var manageBucketsURL: URL?
    var onSplit: (_ splitPoint: Date, _ bucketId: Int?, _ description: String) -> Void

    /// Captured once so the picker's upper bound doesn't move under the user
    /// mid-edit.
    @State private var now = Date()
    @State private var splitPoint: Date
    @State private var bucketId: Int?
    @State private var description: String
    @Environment(\.dismiss) private var dismiss

    private let start: Date

    init(
        flow: CurrentFlow,
        buckets: [Bucket],
        timeZone: TimeZone,
        manageBucketsURL: URL? = nil,
        onSplit: @escaping (_ splitPoint: Date, _ bucketId: Int?, _ description: String) -> Void
    ) {
        self.flow = flow
        self.buckets = buckets
        self.timeZone = timeZone
        self.manageBucketsURL = manageBucketsURL
        self.onSplit = onSplit

        let started = flow.startDate ?? Date()
        start = started
        _splitPoint = State(initialValue: max(started, Date()))
        _bucketId = State(initialValue: flow.timeBucketId)
        _description = State(initialValue: flow.description ?? "")
    }

    private var selectedBucket: Bucket? {
        buckets.first { $0.id == bucketId }
    }

    /// Offsets that cover "I switched a few minutes ago", skipping any that
    /// would land before the flow even started.
    private var quickOffsets: [Int] {
        [5, 15, 30, 60].filter { Double($0 * 60) < now.timeIntervalSince(start) }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker(
                        "Split at",
                        selection: $splitPoint,
                        in: start ... now,
                        displayedComponents: [.date, .hourAndMinute]
                    )
                    .environment(\.timeZone, timeZone)

                    if !quickOffsets.isEmpty {
                        quickOffsetRow
                    }
                } header: {
                    Text("Split point")
                } footer: {
                    Text(bankedSummary)
                }

                Section {
                    NavigationLink {
                        BucketPickerView(
                            buckets: buckets,
                            selectedId: bucketId,
                            manageURL: manageBucketsURL,
                            onSelect: { bucketId = $0 }
                        )
                        .navigationTitle("Bucket")
                        .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        BucketFieldLabel(bucket: selectedBucket)
                    }

                    TextField("Description", text: $description, axis: .vertical)
                        .lineLimit(1 ... 3)
                } header: {
                    Text("Keep tracking as")
                }
            }
            .navigationTitle("Split timer")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Split") {
                        dismiss()
                        onSplit(
                            splitPoint,
                            bucketId,
                            description.trimmingCharacters(in: .whitespacesAndNewlines)
                        )
                    }
                    .disabled(splitPoint <= start)
                }
            }
        }
    }

    private var quickOffsetRow: some View {
        HStack(spacing: 8) {
            ForEach(quickOffsets, id: \.self) { minutes in
                Button("\(minutes)m ago") {
                    splitPoint = now.addingTimeInterval(-Double(minutes * 60))
                }
                .buttonStyle(.bordered)
                .font(.footnote)
            }
        }
    }

    private var bankedSummary: String {
        let banked = max(splitPoint.timeIntervalSince(start), 0)
        return "Saves \(DurationFormatter.compact(seconds: banked)) as an entry in "
            + "\(flow.timeBucketName ?? "this bucket"), then keeps the timer running."
    }
}
