//
//  EntryRow.swift
//  TimeHex
//

import SwiftUI

/// One logged entry: bucket, description, clock range, duration, tags.
///
/// Times are rendered in the **account** timezone passed in, not the device's,
/// so a trip abroad doesn't appear to shift when the work happened.
struct EntryRow: View {
    let entry: Entry
    let timeZone: TimeZone

    var body: some View {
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

                Text(timeRange)
                    .font(.caption)
                    .foregroundStyle(Theme.Colors.tertiaryLabel)

                if !entry.tags.isEmpty {
                    // Wraps rather than clipping when an entry carries several tags.
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 4) { tagChips }
                        VStack(alignment: .leading, spacing: 4) { tagChips }
                    }
                }
            }

            Spacer(minLength: 8)

            Text(DurationFormatter.compact(seconds: entry.duration))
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

    private var timeRange: String {
        // `.timeZone` must be set on the style; the `.timeZone()` *builder*
        // method appends a zone abbreviation instead of changing the zone.
        // `.shortened` keeps the user's 12h/24h locale preference.
        var style = Date.FormatStyle(date: .omitted, time: .shortened)
        style.timeZone = timeZone
        return "\(entry.startDate.formatted(style)) – \(entry.endDate.formatted(style))"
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
