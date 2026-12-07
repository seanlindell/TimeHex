//
//  EntryRow.swift
//  TimeHex
//

import SwiftUI

/// Marks a time range whose two ends fall on different days.
///
/// Clock times alone make an overnight entry look like a data error — a block
/// running 5:45 PM to 12:30 PM the next day reads as ending before it started.
/// That is not an edge case: under the `end_time` split setting an entry is
/// filed under the day it *ended*, so today's list routinely opens with one
/// that began yesterday.
nonisolated enum DayOffsetMarker {
    /// `+1` for the following day, `-1` for the previous one, nothing for a
    /// range that stays inside one day. Signed rather than a bare "+1" badge so
    /// a backwards range (an entry edited to end before it started) is visible
    /// instead of silently looking normal.
    static func text(offset: Int) -> String? {
        guard offset != 0 else { return nil }
        return offset > 0 ? "+\(offset)" : "\(offset)"
    }

    static func appended(to range: String, offset: Int) -> String {
        guard let marker = text(offset: offset) else { return range }
        return "\(range) \(marker)"
    }

    /// The same thing in words — "+1" is compact on screen but opaque read out.
    static func spoken(_ range: String, offset: Int) -> String {
        switch offset {
        case 0: range
        case 1: "\(range), next day"
        case -1: "\(range), previous day"
        case let offset where offset > 1: "\(range), \(offset) days later"
        default: "\(range), \(-offset) days earlier"
        }
    }
}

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
                    // "+1" is compact but opaque read aloud.
                    .accessibilityLabel(Text(spokenTimeRange))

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

    private var timeRange: String {
        DayOffsetMarker.appended(to: clockRange, offset: dayOffset)
    }

    private var spokenTimeRange: String {
        DayOffsetMarker.spoken(clockRange, offset: dayOffset)
    }

    private var clockRange: String {
        // `.timeZone` must be set on the style; the `.timeZone()` *builder*
        // method appends a zone abbreviation instead of changing the zone.
        // `.shortened` keeps the user's 12h/24h locale preference.
        var style = Date.FormatStyle(date: .omitted, time: .shortened)
        style.timeZone = timeZone
        return "\(entry.ownedStartDate.formatted(style)) – \(entry.ownedEndDate.formatted(style))"
    }

    /// Calendar days between the two ends, in the **account** timezone — an
    /// entry crosses midnight where the *user's* day boundary is, not where the
    /// device's is.
    private var dayOffset: Int {
        DayBoundary(timeZone: timeZone).dayOffset(from: entry.ownedStartDate, to: entry.ownedEndDate)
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
