//
//  ElapsedTimerText.swift
//  TimeHex
//

import SwiftUI

/// The running flow's elapsed time, ticking once a second.
///
/// Every tick recomputes `now - start` rather than incrementing a counter, so
/// the reading can't drift: SwiftUI stops refreshing a `TimelineView` while the
/// app is backgrounded, and the first frame after it returns is already correct
/// without any scene-phase handling. It also means a clock change or a long
/// suspension can't leave the timer quietly wrong.
///
/// The schedule is anchored to the flow's own start so the display flips on the
/// same second boundary the elapsed time actually crosses.
struct ElapsedTimerText: View {
    let start: Date
    var font: Font = Theme.Typography.timer

    var body: some View {
        TimelineView(.periodic(from: start, by: 1)) { context in
            let elapsed = context.date.timeIntervalSince(start)

            Text(DurationFormatter.string(seconds: elapsed, alwaysShowHours: true))
                .font(font)
                .foregroundStyle(Theme.Colors.highlighted)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .accessibilityLabel(Text("Elapsed time"))
                // Announced in words; the digits alone read as a time of day.
                .accessibilityValue(Text(DurationFormatter.compact(seconds: elapsed)))
        }
    }
}

#Preview("Timer") {
    VStack(spacing: 24) {
        ElapsedTimerText(start: Date().addingTimeInterval(-125))
        ElapsedTimerText(start: Date().addingTimeInterval(-9000))
    }
    .padding()
}
