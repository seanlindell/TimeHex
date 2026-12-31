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
    var bucketStore: BucketManagementStore?
    /// `observed` is the flow the sheet opened on, which the split is meant for.
    var onSplit: (_ splitPoint: Date, _ bucketId: Int?, _ description: String, _ observed: CurrentFlow) -> Void

    /// Kept from opening: `flow` follows the store when it refreshes, but the
    /// split point below was chosen for this one.
    @State private var observed: CurrentFlow
    /// Captured once so the picker's upper bound doesn't move under the user
    /// mid-edit.
    @State private var now = Date()
    @State private var splitPoint: Date
    @State private var bucketId: Int?
    @State private var description: String
    @Environment(\.dismiss) private var dismiss

    @State private var start: Date

    init(
        flow: CurrentFlow,
        buckets: [Bucket],
        timeZone: TimeZone,
        bucketStore: BucketManagementStore? = nil,
        onSplit: @escaping (_ splitPoint: Date, _ bucketId: Int?, _ description: String, _ observed: CurrentFlow) -> Void
    ) {
        self.flow = flow
        self.buckets = buckets
        self.timeZone = timeZone
        self.bucketStore = bucketStore
        self.onSplit = onSplit
        _observed = State(initialValue: flow)

        let started = flow.startDate ?? Date()
        _start = State(initialValue: started)
        let limit = Self.splitLimit(start: started, now: Date())
        _now = State(initialValue: limit)
        _splitPoint = State(initialValue: limit)
        _bucketId = State(initialValue: flow.timeBucketId)
        _description = State(initialValue: flow.description ?? "")
    }

    static func splitLimit(start: Date, now: Date) -> Date {
        max(start, now)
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
            ThemedForm {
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
                    SectionHeading(title: "Split point")
                } footer: {
                    SectionFooter {
                        Text(bankedSummary)
                    }
                }

                Section {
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

                    TextField("Description", text: $description, axis: .vertical)
                        .lineLimit(1 ... 3)
                } header: {
                    SectionHeading(title: "Keep tracking as")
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
                            description.trimmingCharacters(in: .whitespacesAndNewlines),
                            observed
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
                .buttonStyle(.themed(.quiet))
                .font(Theme.Typography.footnote)
            }
        }
    }

    private var bankedSummary: String {
        let banked = max(splitPoint.timeIntervalSince(start), 0)
        return "Saves \(DurationFormatter.compact(seconds: banked)) as an entry in "
            + "\(flow.timeBucketName ?? "this bucket"), then keeps the timer running."
    }
}
