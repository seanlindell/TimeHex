//
//  GoalWidgetLayoutTests.swift
//  TimeHexTests
//

import CoreGraphics
import SwiftUI
import Testing
@testable import TimeHex

@Suite("Goal widget layout capacity")
struct GoalCompletionWidgetLayoutTests {
    private let standardMedium = CGSize(width: 328, height: 136)
    private let midMedium = CGSize(width: 306, height: 126)
    private let compactMedium = CGSize(width: 260, height: 109)
    private let standardLarge = CGSize(width: 328, height: 344)
    private let midLarge = CGSize(width: 306, height: 322)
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

    @Test("an iPhone 17 shows eight goals in the medium widget and six in the large one, with more to come")
    func currentPhoneCapacity() {
        let medium = GoalCompletionWidgetLayout.mediumPlan(
            goalCount: 10,
            availableSize: CGSize(width: 306, height: 126),
            dynamicTypeSize: .large,
            isStale: false
        )
        #expect(medium.visibleCount == 8)
        let large = GoalCompletionWidgetLayout.largePlan(
            goalCount: 10,
            availableSize: CGSize(width: 306, height: 322),
            dynamicTypeSize: .large
        )
        #expect(large.visibleCount == 6)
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

    @Test("visibleCount + overflowCount equals goalCount and planned content fits across every Dynamic Type size", arguments: [
        DynamicTypeSize.xSmall,
        .small,
        .medium,
        .large,
        .xLarge,
        .xxLarge,
        .xxxLarge,
        .accessibility1,
        .accessibility2,
        .accessibility3,
        .accessibility4,
        .accessibility5,
    ])
    func overflowAndHeightFitAcrossDynamicType(size: DynamicTypeSize) {
        for count in [0, 1, 2, 3, 6, 8, 12] {
            for available in [standardMedium, midMedium, compactMedium] {
                for isStale in [false, true] {
                    let medium = GoalCompletionWidgetLayout.mediumPlan(
                        goalCount: count,
                        availableSize: available,
                        dynamicTypeSize: size,
                        isStale: isStale
                    )
                    #expect(medium.visibleCount + medium.overflowCount == count)
                    #expect(medium.visibleCount >= 0)
                    #expect(medium.overflowCount >= 0)
                    let needed = GoalCompletionWidgetLayout.estimatedMediumHeight(plan: medium, dynamicTypeSize: size)
                    #expect(needed <= available.height + 0.5)
                }
            }

            for available in [standardLarge, midLarge, compactLarge] {
                let large = GoalCompletionWidgetLayout.largePlan(
                    goalCount: count,
                    availableSize: available,
                    dynamicTypeSize: size
                )
                #expect(large.visibleCount + large.overflowCount == count)
                #expect(large.visibleCount >= 0)
                #expect(large.overflowCount >= 0)
                let needed = GoalCompletionWidgetLayout.estimatedLargeHeight(plan: large, dynamicTypeSize: size)
                #expect(needed <= available.height + 0.5)
            }
        }
    }
}
