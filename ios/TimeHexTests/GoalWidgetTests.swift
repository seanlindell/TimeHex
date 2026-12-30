//
//  GoalWidgetTests.swift
//  TimeHexTests
//

import CoreGraphics
import SwiftUI
import Testing
@testable import TimeHex

@Suite("Goal widget formatting & wording")
struct GoalWidgetFormattingTests {
    private func goal(
        name: String = "Deep Work",
        code: String = "DW",
        status: GoalStatusValue,
        duration: Double? = nil,
        minimum: Double? = nil,
        maximum: Double? = nil,
        fractionOfMinimum: Double? = nil,
        formattedDuration: String = "1:00:00"
    ) -> TrackingSnapshot.Goal {
        TrackingSnapshot.Goal(
            id: 1,
            name: name,
            code: code,
            colorHex: "#22c55e",
            status: status,
            fractionOfMinimum: fractionOfMinimum,
            formattedDuration: formattedDuration,
            duration: duration,
            minimum: minimum,
            maximum: maximum
        )
    }

    // MARK: - Duration formatting

    @Test("compactTime shows seconds below one minute and drops them at a minute or above", arguments: [
        (0.0, "0m"),
        (0.4, "0m"),
        (20.0, "20s"),
        (59.9, "59s"),
        (60.0, "1m"),
        (1800.0, "30m"),
        (3600.0, "1h"),
        (4800.0, "1h 20m"),
        (-10.0, "0m"),
    ])
    func compactTime(seconds: Double, expected: String) {
        #expect(GoalWidgetFormatting.compactTime(seconds: seconds) == expected)
    }

    @Test("compactDelta never collapses a positive sub-minute difference to 0m", arguments: [
        (0.2, "1s"),
        (20.0, "20s"),
        (59.1, "1m"),
        (60.0, "1m"),
        (2400.0, "40m"),
        (5100.0, "1h 25m"),
    ])
    func compactDelta(seconds: Double, expected: String) {
        #expect(GoalWidgetFormatting.compactDelta(seconds: seconds) == expected)
    }

    // MARK: - Tracked against target

    @Test("tracked against target formats all bound shapes")
    func trackedAgainstTarget() {
        let minOnly = goal(status: .incomplete, duration: 4800, minimum: 7200)
        #expect(GoalWidgetFormatting.trackedAgainstTargetText(for: minOnly) == "1h 20m / 2h")
        #expect(GoalWidgetFormatting.spokenTrackedAgainstTarget(for: minOnly) == "1h 20m of 2h minimum")

        let maxOnly = goal(status: .complete, duration: 1200, maximum: 3600)
        #expect(GoalWidgetFormatting.trackedAgainstTargetText(for: maxOnly) == "20m / 1h max")
        #expect(GoalWidgetFormatting.spokenTrackedAgainstTarget(for: maxOnly) == "20m of 1h maximum")

        let bounded = goal(status: .complete, duration: 5700, minimum: 3600, maximum: 7200)
        #expect(GoalWidgetFormatting.trackedAgainstTargetText(for: bounded) == "1h 35m / 1h–2h")
        #expect(GoalWidgetFormatting.spokenTrackedAgainstTarget(for: bounded) == "1h 35m of 1h to 2h")

        let exact = goal(status: .incomplete, duration: 2700, minimum: 3600, maximum: 3600)
        #expect(GoalWidgetFormatting.trackedAgainstTargetText(for: exact) == "45m / 1h")
        #expect(GoalWidgetFormatting.spokenTrackedAgainstTarget(for: exact) == "45m of 1h")

        let unbounded = goal(status: .complete, duration: 1800)
        #expect(GoalWidgetFormatting.trackedAgainstTargetText(for: unbounded) == "30m")

        let legacy = goal(status: .incomplete, formattedDuration: "1:20:00")
        #expect(GoalWidgetFormatting.trackedAgainstTargetText(for: legacy) == "1:20:00")
    }

    // MARK: - Status wording across goal configurations

    @Test("minimum-only goal wording covers incomplete, met, and failed")
    func minOnlyStatus() {
        let incomplete = GoalWidgetFormatting.statusSummary(
            for: goal(status: .incomplete, duration: 4800, minimum: 7200)
        )
        #expect(incomplete.text == "40m left")
        #expect(incomplete.spoken == "40m left to reach minimum")
        #expect(incomplete.tone == .inProgress)
        #expect(incomplete.symbolName == nil)

        let met = GoalWidgetFormatting.statusSummary(
            for: goal(status: .complete, duration: 8100, minimum: 7200)
        )
        #expect(met.text == "Met")
        #expect(met.spoken == "met")
        #expect(met.tone == .met)
        #expect(met.symbolName == "checkmark")

        let failed = GoalWidgetFormatting.statusSummary(
            for: goal(status: .fail, duration: 4800, minimum: 7200)
        )
        #expect(failed.text == "40m short")
        #expect(failed.spoken == "40m short of minimum")
        #expect(failed.tone == .missed)
        #expect(failed.symbolName == "xmark")
    }

    @Test("maximum-only goal wording covers under cap, at cap, and over")
    func maxOnlyStatus() {
        let under = GoalWidgetFormatting.statusSummary(
            for: goal(status: .complete, duration: 1200, maximum: 3600)
        )
        #expect(under.text == "40m left")
        #expect(under.spoken == "met, 40m left before maximum")
        #expect(under.tone == .met)
        #expect(under.symbolName == "checkmark")

        let atCap = GoalWidgetFormatting.statusSummary(
            for: goal(status: .complete, duration: 3600, maximum: 3600)
        )
        #expect(atCap.text == "At max")
        #expect(atCap.spoken == "met, at maximum")
        #expect(atCap.tone == .met)
        #expect(atCap.symbolName == "checkmark")

        let over = GoalWidgetFormatting.statusSummary(
            for: goal(status: .over, duration: 4200, maximum: 3600)
        )
        #expect(over.text == "10m over")
        #expect(over.spoken == "10m over maximum")
        #expect(over.tone == .over)
        #expect(over.symbolName == "xmark")
    }

    @Test("bounded (min and max) goal wording covers below min, in range, at max, exact, and over")
    func boundedStatus() {
        let belowMin = GoalWidgetFormatting.statusSummary(
            for: goal(status: .incomplete, duration: 2700, minimum: 3600, maximum: 7200)
        )
        #expect(belowMin.text == "15m left")
        #expect(belowMin.spoken == "15m left to reach minimum")
        #expect(belowMin.tone == .inProgress)

        let inRange = GoalWidgetFormatting.statusSummary(
            for: goal(status: .complete, duration: 5700, minimum: 3600, maximum: 7200)
        )
        #expect(inRange.text == "Met · 25m left")
        #expect(inRange.spoken == "met, 25m left before maximum")
        #expect(inRange.tone == .met)
        #expect(inRange.symbolName == "checkmark")

        let atMax = GoalWidgetFormatting.statusSummary(
            for: goal(status: .complete, duration: 7200, minimum: 3600, maximum: 7200)
        )
        #expect(atMax.text == "Met · at max")
        #expect(atMax.spoken == "met, at maximum")
        #expect(atMax.tone == .met)

        let exactMet = GoalWidgetFormatting.statusSummary(
            for: goal(status: .complete, duration: 3600, minimum: 3600, maximum: 3600)
        )
        #expect(exactMet.text == "Met")
        #expect(exactMet.spoken == "met")

        let over = GoalWidgetFormatting.statusSummary(
            for: goal(status: .over, duration: 8100, minimum: 3600, maximum: 7200)
        )
        #expect(over.text == "15m over")
        #expect(over.tone == .over)
    }

    @Test("sub-minute remaining and over deltas show seconds instead of 0m")
    func subMinuteDeltas() {
        let almostMet = GoalWidgetFormatting.statusSummary(
            for: goal(status: .incomplete, duration: 3580, minimum: 3600)
        )
        #expect(almostMet.text == "20s left")

        let barelyOver = GoalWidgetFormatting.statusSummary(
            for: goal(status: .over, duration: 3600.4, maximum: 3600)
        )
        #expect(barelyOver.text == "1s over")
    }

    // MARK: - Progress bar math & accessibility

    @Test("barFraction scales against maximum when bounded or max-only, and minimum otherwise")
    func barFractions() {
        let maxOnlyUnder = goal(status: .complete, duration: 1200, maximum: 3600)
        #expect(abs(maxOnlyUnder.barFraction - (1.0 / 3.0)) < 0.001)
        #expect(maxOnlyUnder.minimumMarkFraction == nil)

        let maxOnlyOver = goal(status: .over, duration: 4200, maximum: 3600)
        #expect(maxOnlyOver.barFraction == 1)

        let bounded = goal(status: .complete, duration: 5400, minimum: 3600, maximum: 7200)
        #expect(bounded.barFraction == 0.75)
        #expect(bounded.minimumMarkFraction == 0.5)

        let minOnly = goal(status: .incomplete, duration: 3600, minimum: 7200, fractionOfMinimum: 0.5)
        #expect(minOnly.barFraction == 0.5)
        #expect(minOnly.minimumMarkFraction == nil)
    }

    @Test("accessibility labels match what medium and large rows present")
    func accessibilityLabels() {
        let sample = goal(
            name: "Deep Work",
            status: .incomplete,
            duration: 4800,
            minimum: 7200,
            fractionOfMinimum: 4800 / 7200
        )

        #expect(
            GoalWidgetFormatting.mediumAccessibilityLabel(for: sample)
                == "Deep Work, 1h 20m, 40m left to reach minimum"
        )
        #expect(
            GoalWidgetFormatting.largeAccessibilityLabel(for: sample)
                == "Deep Work, 1h 20m of 2h minimum, 40m left to reach minimum"
        )
    }
}

@Suite("Goal widget layout capacity")
struct GoalCompletionWidgetLayoutTests {
    private let standardMedium = CGSize(width: 328, height: 136)
    private let compactMedium = CGSize(width: 260, height: 109)
    private let standardLarge = CGSize(width: 328, height: 344)
    private let compactLarge = CGSize(width: 260, height: 279)

    @Test("medium widget shows at least six goals at default text size on standard and compact phones")
    func mediumShowsAtLeastSixGoals() {
        let standard = GoalCompletionWidgetLayout.mediumPlan(
            goalCount: 10,
            availableSize: standardMedium,
            dynamicTypeSize: .large,
            isStale: false
        )
        #expect(standard.columns == 2)
        #expect(standard.visibleCount == 8)
        #expect(standard.overflowCount == 2)
        #expect(!standard.usesBottomOverflowFooter)

        let compact = GoalCompletionWidgetLayout.mediumPlan(
            goalCount: 10,
            availableSize: compactMedium,
            dynamicTypeSize: .large,
            isStale: false
        )
        #expect(compact.columns == 2)
        #expect(compact.visibleCount >= 6)
        #expect(compact.visibleCount + compact.overflowCount == 10)
    }

    @Test("medium widget moves overflow to bottom footer when stale badge occupies the header")
    func mediumStaleOverflowUsesFooter() {
        let plan = GoalCompletionWidgetLayout.mediumPlan(
            goalCount: 10,
            availableSize: standardMedium,
            dynamicTypeSize: .large,
            isStale: true
        )
        #expect(plan.usesBottomOverflowFooter)
        #expect(plan.visibleCount >= 6)
        #expect(plan.visibleCount + plan.overflowCount == 10)

        let fitsWithoutOverflow = GoalCompletionWidgetLayout.mediumPlan(
            goalCount: 6,
            availableSize: standardMedium,
            dynamicTypeSize: .large,
            isStale: true
        )
        #expect(!fitsWithoutOverflow.usesBottomOverflowFooter)
        #expect(fitsWithoutOverflow.visibleCount == 6)
        #expect(fitsWithoutOverflow.overflowCount == 0)
    }

    @Test("medium widget switches to one column at accessibility text sizes")
    func mediumAccessibilitySingleColumn() {
        let plan = GoalCompletionWidgetLayout.mediumPlan(
            goalCount: 8,
            availableSize: standardMedium,
            dynamicTypeSize: .accessibility2,
            isStale: false
        )
        #expect(plan.columns == 1)
        #expect(plan.visibleCount >= 1)
        #expect(plan.visibleCount + plan.overflowCount == 8)
    }

    @Test("large widget shows as many goals as fit and computes exact +N more")
    func largeOverflowIsExact() {
        let fits = GoalCompletionWidgetLayout.largePlan(
            goalCount: 6,
            availableSize: standardLarge,
            dynamicTypeSize: .large
        )
        #expect(fits.columns == 1)
        #expect(fits.visibleCount == 6)
        #expect(fits.overflowCount == 0)
        #expect(!fits.usesBottomOverflowFooter)

        let overflows = GoalCompletionWidgetLayout.largePlan(
            goalCount: 10,
            availableSize: standardLarge,
            dynamicTypeSize: .large
        )
        #expect(overflows.visibleCount >= 6)
        #expect(overflows.overflowCount == 10 - overflows.visibleCount)
        #expect(overflows.usesBottomOverflowFooter)

        let compact = GoalCompletionWidgetLayout.largePlan(
            goalCount: 10,
            availableSize: compactLarge,
            dynamicTypeSize: .large
        )
        #expect(compact.visibleCount >= 4)
        #expect(compact.visibleCount + compact.overflowCount == 10)
    }

    @Test("visibleCount + overflowCount always equals goalCount across Dynamic Type sizes", arguments: [
        DynamicTypeSize.xSmall,
        .large,
        .xxLarge,
        .xxxLarge,
        .accessibility1,
        .accessibility3,
        .accessibility5,
    ])
    func overflowInvariantAcrossDynamicType(size: DynamicTypeSize) {
        for count in [0, 1, 3, 6, 8, 12] {
            for isStale in [false, true] {
                let medium = GoalCompletionWidgetLayout.mediumPlan(
                    goalCount: count,
                    availableSize: standardMedium,
                    dynamicTypeSize: size,
                    isStale: isStale
                )
                #expect(medium.visibleCount + medium.overflowCount == count)
                #expect(medium.visibleCount >= 0)
                #expect(medium.overflowCount >= 0)
            }

            let large = GoalCompletionWidgetLayout.largePlan(
                goalCount: count,
                availableSize: standardLarge,
                dynamicTypeSize: size
            )
            #expect(large.visibleCount + large.overflowCount == count)
            #expect(large.visibleCount >= 0)
            #expect(large.overflowCount >= 0)
        }
    }
}
