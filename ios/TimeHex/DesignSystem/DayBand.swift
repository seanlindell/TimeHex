//
//  DayBand.swift
//  TimeHex
//

import SwiftUI

/// A stretch of a day in one bucket's color.
nonisolated struct DayBandBlock: Identifiable, Hashable {
    let id: Int
    let start: Date
    let end: Date
    let code: String
    let name: String
    var note: String?
    let colorHex: String?
    /// The account's zone at each end, as the entry's row reads it. Nil is today's zone.
    var startZone: TimeZone?
    var endZone: TimeZone?

    var duration: TimeInterval {
        end.timeIntervalSince(start)
    }
}

/// Where the band puts things.
nonisolated enum DayBandLayout {
    /// The clock a past day was tracked by, also after the account moved: the
    /// zone of the first start or end that falls on the day in its own zone. An
    /// entry can begin the day before, in a zone the day never had.
    static func zone(of blocks: [DayBandBlock], on dayKey: String) -> TimeZone? {
        for block in blocks.sorted(by: { $0.start < $1.start }) {
            // An end at midnight closes the day before it.
            let last = max(block.start, block.end.addingTimeInterval(-1))
            for (date, zone) in [(block.start, block.startZone), (last, block.endZone)] {
                if let zone, DayBoundary(timeZone: zone).dayKey(for: date) == dayKey {
                    return zone
                }
            }
        }
        return nil
    }

    struct Lane: Equatable {
        let index: Int
        let count: Int
    }

    /// Less than this is two clock times touching, not two things at once.
    private static let touching: TimeInterval = 60

    /// Blocks that share time each get a lane of their own, so neither hides the other.
    static func lanes(for blocks: [DayBandBlock]) -> [Int: Lane] {
        var placed: [Int: Lane] = [:]
        var stretch: [(id: Int, lane: Int)] = []
        var freeAt: [Date] = []

        func finish() {
            for block in stretch {
                placed[block.id] = Lane(index: block.lane, count: freeAt.count)
            }
            stretch = []
            freeAt = []
        }

        for block in blocks.sorted(by: { $0.start == $1.start ? $0.end > $1.end : $0.start < $1.start }) {
            let isFree = { (end: Date) in end.timeIntervalSince(block.start) < touching }
            if freeAt.allSatisfy(isFree) {
                finish()
            }
            let lane = freeAt.firstIndex(where: isFree) ?? freeAt.count
            if lane == freeAt.count {
                freeAt.append(block.end)
            } else {
                freeAt[lane] = max(freeAt[lane], block.end)
            }
            stretch.append((block.id, lane))
        }
        finish()
        return placed
    }

    /// The block under a finger, or the nearest one within reach of it: a short
    /// entry can be two points wide. The lane under the finger comes first, so a
    /// long block beside it doesn't win (`touch.y` runs from 0 to 1).
    static func hit(_ blocks: [DayBandBlock], at touch: CGPoint, reach: CGFloat, bounds: (DayBandBlock) -> ClosedRange<CGFloat>) -> Int? {
        let lanes = lanes(for: blocks)
        func gap(_ value: CGFloat, _ range: ClosedRange<CGFloat>) -> CGFloat {
            max(range.lowerBound - value, value - range.upperBound, 0)
        }
        return blocks
            .map { block in
                let lane = lanes[block.id] ?? Lane(index: 0, count: 1)
                let rows = CGFloat(lane.index) / CGFloat(lane.count) ... CGFloat(lane.index + 1) / CGFloat(lane.count)
                return (id: block.id, across: gap(touch.x, bounds(block)), down: gap(touch.y, rows))
            }
            .filter { $0.across < reach }
            .min { ($0.down, $0.across) < ($1.down, $1.across) }?
            .id
    }

    /// The instants of the day's sixth hours (6, 12 and 18), counted by quarters
    /// of an hour: a clock change moves the full hours off the ones from midnight.
    static func hours(from start: Date, to end: Date, timeZone: TimeZone) -> [(date: Date, hour: Int)] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return stride(from: start.timeIntervalSince1970, to: end.timeIntervalSince1970, by: 900).compactMap { seconds in
            let date = Date(timeIntervalSince1970: seconds)
            let parts = calendar.dateComponents([.hour, .minute], from: date)
            guard parts.minute == 0, let hour = parts.hour, hour > 0, hour % 6 == 0 else { return nil }
            return (date, hour)
        }
    }
}

/// A day's 24 hours as one strip, each entry where it happened, in its bucket's
/// color.
///
/// A picture of the list under it. Touching it, or sliding a finger along it,
/// names the block under the finger. VoiceOver gets one sentence, since the
/// entries themselves are in the list.
struct DayBand: View {
    let blocks: [DayBandBlock]
    let dayStart: Date
    let dayEnd: Date
    let timeZone: TimeZone
    /// The current instant, when it falls in this day.
    var now: Date?

    @Environment(\.locale) private var locale
    @State private var selected: Int?
    @ScaledMetric(relativeTo: .caption) private var labelHeight: CGFloat = 16

    private var span: ClosedRange<Date> {
        let start = min(dayStart, blocks.map(\.start).min() ?? dayStart)
        let end = max(dayEnd, blocks.map(\.end).max() ?? dayEnd)
        return start ... max(end, start.addingTimeInterval(1))
    }

    private var active: DayBandBlock? {
        blocks.first { $0.id == selected }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            GeometryReader { geometry in
                strip(width: geometry.size.width)
                    .contentShape(.rect)
                    .onTapGesture { point in
                        let hit = block(at: point, width: geometry.size.width)
                        selected = hit == selected ? nil : hit
                    }
                    .simultaneousGesture(
                        DragGesture(minimumDistance: 14)
                            .onChanged { drag in
                                guard abs(drag.translation.width) > abs(drag.translation.height),
                                      let hit = block(at: drag.location, width: geometry.size.width) else { return }
                                selected = hit
                            }
                    )
            }
            .frame(height: 64)
            // Time runs left to right in every language; so do the touches on it.
            .environment(\.layoutDirection, .leftToRight)

            hourLabels
                .frame(height: labelHeight)
                .environment(\.layoutDirection, .leftToRight)

            if let active {
                caption(active)
            }
        }
        .sensoryFeedback(.selection, trigger: selected)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(spoken))
    }

    private func strip(width: CGFloat) -> some View {
        let lanes = DayBandLayout.lanes(for: blocks)
        return ZStack(alignment: .topLeading) {
            Theme.Colors.inset.opacity(0.55)

            ForEach(DayBandLayout.hours(from: dayStart, to: dayEnd, timeZone: timeZone), id: \.date) { hour in
                Theme.Colors.border
                    .frame(width: 1)
                    .offset(x: position(hour.date) * width)
            }

            ForEach(blocks) { block in
                let lane = lanes[block.id] ?? DayBandLayout.Lane(index: 0, count: 1)
                let blockWidth = max(2, (position(block.end) - position(block.start)) * width - 1.5)
                let height = 64 / CGFloat(lane.count)
                Color.bucket(block.colorHex)
                    .overlay(alignment: .bottomLeading) {
                        if blockWidth > 44 {
                            blockLabel(block, showsTime: lane.count == 1 && blockWidth > 62)
                        }
                    }
                    .frame(width: blockWidth, height: lane.count == 1 ? height : height - 1.5)
                    .clipped()
                    .opacity(selected == nil || selected == block.id ? 1 : 0.35)
                    .offset(x: position(block.start) * width, y: height * CGFloat(lane.index))
            }

            if let now, span.contains(now) {
                Theme.Colors.highlighted
                    .frame(width: 2)
                    .offset(x: position(now) * width - 1)
            }
        }
        .frame(width: width, height: 64)
        .clipShape(.rect(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.Colors.border, lineWidth: 1))
    }

    private func blockLabel(_ block: DayBandBlock, showsTime: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(block.code)
                .font(.custom(ManropeWeight.heavy.rawValue, fixedSize: 13))
            if showsTime {
                Text(DurationFormatter.compact(seconds: block.duration))
                    .font(.custom(ManropeWeight.semibold.rawValue, fixedSize: 10.5))
            }
        }
        .lineLimit(1)
        .foregroundStyle(Color.inkOn(block.colorHex))
        .padding(6)
    }

    private var hourLabels: some View {
        GeometryReader { geometry in
            ForEach(DayBandLayout.hours(from: dayStart, to: dayEnd, timeZone: timeZone), id: \.date) { hour in
                Text(ClockText.hour(hour.hour, locale: locale))
                    .font(Theme.Typography.caption)
                    .foregroundStyle(Theme.Colors.muted)
                    .lineLimit(1)
                    .fixedSize()
                    .position(x: position(hour.date) * geometry.size.width, y: geometry.size.height / 2)
            }
        }
    }

    private func caption(_ block: DayBandBlock) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Circle()
                .fill(Color.bucket(block.colorHex))
                .overlay(Circle().strokeBorder(Theme.Colors.muted.opacity(0.5), lineWidth: 1))
                .frame(width: 10, height: 10)
            VStack(alignment: .leading, spacing: 1) {
                Text(block.note ?? block.name)
                    .font(Theme.Typography.footnoteStrong)
                    .foregroundStyle(Theme.Colors.highlighted)
                    .lineLimit(1)
                Text("\(clock(block.start, block.startZone)) – \(clock(block.end, block.endZone))")
                    .font(Theme.Typography.caption)
                    .foregroundStyle(Theme.Colors.muted)
            }
            Spacer(minLength: 8)
            Text(DurationFormatter.compact(seconds: block.duration))
                .font(Theme.Typography.duration)
                .foregroundStyle(Theme.Colors.highlighted)
        }
    }

    private func position(_ date: Date) -> CGFloat {
        CGFloat(date.timeIntervalSince(span.lowerBound) / span.upperBound.timeIntervalSince(span.lowerBound))
    }

    private func block(at touch: CGPoint, width: CGFloat) -> Int? {
        DayBandLayout.hit(blocks, at: CGPoint(x: touch.x, y: touch.y / 64), reach: 16) { block in
            let start = position(block.start) * width
            return start ... max(position(block.end) * width, start + 2)
        }
    }

    private func clock(_ date: Date, _ zone: TimeZone?) -> String {
        ClockText.time(date, timeZone: zone ?? timeZone, locale: locale)
    }

    private var spoken: String {
        guard let first = blocks.min(by: { $0.start < $1.start }), let last = blocks.max(by: { $0.end < $1.end }) else {
            return "Timeline: nothing tracked"
        }
        let count = blocks.count == 1 ? "1 entry" : "\(blocks.count) entries"
        return "Timeline of \(count), from \(clock(first.start, first.startZone)) to \(clock(last.end, last.endZone))"
    }
}
