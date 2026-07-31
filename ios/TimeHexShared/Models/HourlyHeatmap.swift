//
//  HourlyHeatmap.swift
//  TimeHex
//

import Foundation

/// The bucket that ran most often in each hour of a date range, from
/// `GET /api/entry/heatmap?startDate=…&endDate=…`.
///
/// Mirrors `shared/types/view/HourlyHeatmapView.ts`. `weekly[dayIndex][hour]`
/// is the winning bucket id for that day-of-week/hour slot (dayIndex 0 = Sunday
/// … 6 = Saturday), nil when nothing was logged; `combined[hour]` is the same
/// winner computed across the whole week.
nonisolated struct HourlyHeatmap: Decodable, Hashable, Sendable {
    let buckets: [HeatmapBucket]
    let weekly: [[Int?]]
    let combined: [Int?]

    static let empty = HourlyHeatmap(
        buckets: [],
        weekly: Array(repeating: Array(repeating: nil, count: 24), count: 7),
        combined: Array(repeating: nil, count: 24)
    )

    enum CodingKeys: String, CodingKey {
        case buckets = "Buckets"
        case weekly = "Weekly"
        case combined = "Combined"
    }

    /// False when every slot is empty, which is what an untracked range looks
    /// like — the endpoint answers with a full grid of nils, not an error.
    var hasData: Bool {
        !buckets.isEmpty && combined.contains { $0 != nil }
    }

    private var bucketsById: [Int: HeatmapBucket] {
        Dictionary(buckets.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    /// The bucket in one cell. `dayIndex` nil asks the combined single column.
    func bucket(hour: Int, dayIndex: Int? = nil) -> HeatmapBucket? {
        let id: Int?
        if let dayIndex {
            guard weekly.indices.contains(dayIndex), weekly[dayIndex].indices.contains(hour) else { return nil }
            id = weekly[dayIndex][hour]
        } else {
            guard combined.indices.contains(hour) else { return nil }
            id = combined[hour]
        }
        return id.flatMap { bucketsById[$0] }
    }
}

/// A bucket referenced by the heatmap — enough for the cell colour and legend.
nonisolated struct HeatmapBucket: Decodable, Identifiable, Hashable, Sendable {
    let id: Int
    let name: String
    let color: String

    enum CodingKeys: String, CodingKey {
        case id = "Id"
        case name = "Name"
        case color = "Color"
    }
}
