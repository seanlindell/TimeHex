//
//  GoalManagementModelTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Decoding for the shapes only the M6 management screens read.
@Suite("Management model decoding")
struct ManagementModelDecodingTests {
    private func decode<T: Decodable>(_ type: T.Type, from json: String) throws -> T {
        try JSONDecoder().decode(type, from: Fixtures.data(json))
    }

    @Test("goal/all decodes a decimal weight sent as a string")
    func goalListWeight() throws {
        let goals = try decode([Goal].self, from: Fixtures.goals)

        #expect(goals.map(\.id) == [5, 6])
        // Drizzle serializes Postgres `decimal` as a string, so a plain
        // `Double` decode fails the whole response.
        #expect(goals[0].weight == 1)
        #expect(goals[1].weight == 0.5)
        #expect(goals[0].favorite)
        #expect(goals[0].hash == nil)
        #expect(goals[1].hash == "abc")
    }

    @Test("goal/[id] decodes a numeric weight and its bucket ids")
    func editGoalDecoding() throws {
        let goal = try decode(EditGoal.self, from: Fixtures.editGoal)

        #expect(goal.weight == 1.5)
        #expect(goal.buckets == [1, 2])
    }

    @Test("goal ranges decode both bounds, including an open-ended one")
    func rangeDecoding() throws {
        let ranges = try decode([GoalRange].self, from: Fixtures.goalRanges)

        #expect(ranges[0].minimum == 7200)
        #expect(ranges[0].maximum == 14400)
        #expect(ranges[0].timeType == .weekdays)
        #expect(ranges[1].maximum == nil)
    }

    @Test("a goal range round-trips through the shape goal/create takes")
    func rangeRoundTrip() throws {
        let original = GoalRange(id: 11, timeGoalId: 5, minimum: 7200, maximum: nil, timeType: .allDays)
        let encoded = try JSONEncoder().encode(original)

        #expect(try JSONDecoder().decode(GoalRange.self, from: encoded) == original)
    }

    @Test("a goal override decodes its day key and optional bounds")
    func overrideDecoding() throws {
        let override = try decode(GoalOverride.self, from: Fixtures.goalOverride)

        #expect(override.timeGoalId == 5)
        #expect(override.date == "2026-08-01")
        #expect(override.minimum == 900)
        #expect(override.maximum == nil)
        #expect(override.reason == "Travel day")
    }

    @Test("an existing override saves on the goal version it was loaded with")
    func overrideSavesOnLoadedVersion() {
        // Opened from a day report that showed version 5; the goal was edited
        // elsewhere since, which moved the override onto version 9.
        #expect(GoalOverrideEditorView.goalIdToSave(openedWith: 5, loadedGoalId: 9) == 9)
        // A new override has nothing loaded and uses the version it was opened for.
        #expect(GoalOverrideEditorView.goalIdToSave(openedWith: 5, loadedGoalId: nil) == 5)
    }

    @Test("a bucket delete impact decodes its entry count")
    func deleteImpactDecoding() throws {
        #expect(try decode(BucketDeleteImpact.self, from: Fixtures.bucketDeleteImpact).entryCount == 12)
    }
}

/// The goal form's rules, which are the only real behavior in the editor.
@Suite("Goal draft")
struct GoalDraftTests {
    private func draft(ranges: [GoalRange]) -> GoalDraft {
        GoalDraft(name: "Focus", code: "FOCU", colorHex: "#22c55e", buckets: [1], ranges: ranges)
    }

    @Test("a new draft starts as one all-days window, like the web's form")
    func defaultShape() {
        let draft = GoalDraft(colorHex: "#22c55e")

        #expect(draft.shape == .allDays)
        #expect(draft.ranges.map(\.timeType) == [.allDays])
        #expect(draft.ranges[0].minimum == 0)
    }

    @Test("the shape is read off the first range")
    func inferredShape() {
        let cases: [(GoalTimeType, GoalShape)] = [
            (.allDays, .allDays),
            (.weekdays, .weekdayWeekend),
            (.weekends, .weekdayWeekend),
            (.tuesday, .perDay),
        ]

        for (timeType, expected) in cases {
            let subject = draft(ranges: [GoalRange(minimum: nil, maximum: nil, timeType: timeType)])
            #expect(subject.shape == expected, "\(timeType.rawValue) should read as \(expected.rawValue)")
        }

        // A goal with no ranges at all is treated as the default rather than
        // crashing the form.
        #expect(draft(ranges: []).shape == .allDays)
    }

    @Test("switching to per-day copies the existing bounds onto all seven days")
    func expandingShapeKeepsBounds() {
        var draft = draft(ranges: [GoalRange(minimum: 3600, maximum: 7200, timeType: .allDays)])

        draft.apply(shape: .perDay)

        #expect(draft.ranges.map(\.timeType) == GoalTimeType.namedDays)
        #expect(draft.ranges.allSatisfy { $0.minimum == 3600 && $0.maximum == 7200 })
    }

    @Test("expanding a weekday/weekend pair keeps each group's own bounds")
    func expandingKeepsWeekendBounds() {
        var draft = draft(ranges: [
            GoalRange(minimum: 7200, maximum: nil, timeType: .weekdays),
            GoalRange(minimum: 1800, maximum: 3600, timeType: .weekends),
        ])

        draft.apply(shape: .perDay)

        // Saturday and Sunday must keep the *weekend* window. Falling back to
        // the first range would hand them the weekday minimum and silently
        // rewrite half the goal.
        let byDay = Dictionary(uniqueKeysWithValues: draft.ranges.map { ($0.timeType, $0) })
        #expect(byDay[.monday]?.minimum == 7200)
        #expect(byDay[.friday]?.minimum == 7200)
        #expect(byDay[.saturday]?.minimum == 1800)
        #expect(byDay[.saturday]?.maximum == 3600)
        #expect(byDay[.sunday]?.minimum == 1800)
    }

    @Test("collapsing named days back to a pair takes each group's bounds")
    func collapsingToWeekdayWeekend() {
        var draft = draft(ranges: GoalTimeType.namedDays.map { day in
            let isWeekend = day == .saturday || day == .sunday
            return GoalRange(minimum: isWeekend ? 1800 : 7200, maximum: nil, timeType: day)
        })

        draft.apply(shape: .weekdayWeekend)

        #expect(draft.ranges.map(\.timeType) == [.weekdays, .weekends])
        #expect(draft.ranges[0].minimum == 7200)
        #expect(draft.ranges[1].minimum == 1800)
    }

    @Test("a shape keeps the bounds of a range that already covered those days")
    func shapeReusesMatchingRange() {
        var draft = draft(ranges: [
            GoalRange(minimum: 3600, maximum: nil, timeType: .weekdays),
            GoalRange(minimum: 900, maximum: nil, timeType: .weekends),
        ])

        draft.apply(shape: .allDays)
        draft.apply(shape: .weekdayWeekend)

        // The all-days hop keeps the weekday bound (it was first), and coming
        // back applies it to both — nothing invents a number the user didn't set.
        #expect(draft.ranges.map(\.minimum) == [3600, 3600])
    }

    @Test("re-applying the current shape leaves the ranges alone")
    func idempotentShape() {
        var draft = draft(ranges: [GoalRange(id: 11, timeGoalId: 5, minimum: 60, maximum: nil, timeType: .allDays)])
        let before = draft.ranges

        draft.apply(shape: .allDays)

        #expect(draft.ranges == before)
    }

    @Test("a goal needs a name, a valid code, a positive weight, and a bucket")
    func validation() {
        var draft = GoalDraft(name: "Focus", code: "FOCU", colorHex: "#22c55e", buckets: [1])
        #expect(draft.isValid)

        draft.buckets = []
        #expect(!draft.isValid)

        draft.buckets = [1]
        draft.weight = 0
        #expect(!draft.isValid)

        draft.weight = 1
        draft.code = "F"
        #expect(!draft.isValid)

        draft.code = "focu"
        #expect(!draft.isValid)

        draft.code = "FOCU"
        draft.name = "   "
        #expect(!draft.isValid)
    }

    @Test("a minimum above a maximum is named and blocks the save")
    func impossibleRange() {
        let draft = draft(ranges: [
            GoalRange(minimum: 7200, maximum: 3600, timeType: .weekdays),
            GoalRange(minimum: 900, maximum: nil, timeType: .weekends),
        ])

        // The server refuses an inverted range, so saving it could only fail;
        // the footer names the day it was, which the server's message can't.
        #expect(!draft.isValid)
        #expect(draft.impossibleRanges.map(\.timeType) == [.weekdays])
    }

    @Test("the request body trims the name and code and carries the ranges")
    func inputMapping() {
        var draft = GoalDraft(name: "  Focus  ", code: " FOCU ", colorHex: "#22c55e", weight: 1.5, buckets: [2, 1])
        draft.apply(shape: .weekdayWeekend)

        let input = draft.input
        #expect(input.name == "Focus")
        #expect(input.code == "FOCU")
        #expect(input.weight == 1.5)
        #expect(input.buckets == [2, 1])
        #expect(input.goalRanges.map(\.timeType) == [.weekdays, .weekends])
    }
}
