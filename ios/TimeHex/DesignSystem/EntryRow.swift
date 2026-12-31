//
//  EntryRow.swift
//  TimeHex
//

import SwiftUI

/// One logged entry: bucket, description, clock range, duration, tags.
struct EntryRow: View {
    let entry: Entry
    let timeZone: TimeZone
    @Environment(\.locale) private var locale

    var body: some View {
        let range = EntryTimeRange(entry: entry, accountZone: timeZone, locale: locale)
        HStack(alignment: .top, spacing: Theme.Metrics.rowSpacing) {
            BucketChip(
                code: entry.timeBucketCode ?? "—",
                colorHex: entry.timeBucketColor,
                size: .compact
            )

            VStack(alignment: .leading, spacing: 4) {
                Text(entry.timeBucketName ?? "No bucket")
                    .font(.body)
                    .foregroundStyle(Theme.Colors.label)

                if let description = entry.description, !description.isEmpty {
                    Text(description)
                        .font(.footnote)
                        .foregroundStyle(Theme.Colors.secondaryLabel)
                        .lineLimit(2)
                }

                Text(DayOffsetMarker.appended(to: range.clockRange, offset: range.dayOffset))
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.tertiaryLabel)
                    // "+1" is compact but opaque read aloud.
                    .accessibilityLabel(Text(DayOffsetMarker.spoken(range.clockRange, offset: range.dayOffset)))

                if !entry.tags.isEmpty {
                    // Wraps rather than clipping when an entry carries several tags.
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 4) { tagChips }
                        VStack(alignment: .leading, spacing: 4) { tagChips }
                    }
                }
            }

            Spacer(minLength: 8)

            Text(DurationFormatter.compact(seconds: entry.ownedDuration))
                .font(Theme.Typography.duration)
                .foregroundStyle(Theme.Colors.secondaryLabel)
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
    }

    private var tagChips: some View {
        ForEach(entry.tags) { tag in
            TagChip(code: tag.code, colorHex: tag.color)
        }
    }
}

#Preview("Entry rows") {
    let tags = [EntryTag(id: 1, name: "focus", code: "focus", color: "#8b5cf6")]
    let entry = Entry(
        id: 1,
        startTime: 1_770_000_000,
        endTime: 1_770_007_200,
        description: "Wrote the networking layer",
        timeBucketId: 2,
        timeBucketName: "Deep Work",
        timeBucketCode: "DW",
        timeBucketColor: "#22c55e",
        tags: tags
    )

    return List {
        EntryRow(entry: entry, timeZone: TimeZone(identifier: "America/Chicago") ?? .current)
    }
}
