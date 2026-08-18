//
//  ModelDecodingTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #71 acceptance: a fixture for every MVP endpoint decodes.
@Suite("Model decoding")
struct ModelDecodingTests {
    private let decoder = JSONDecoder()

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try decoder.decode(type, from: Fixtures.data(json))
    }

    // MARK: - Buckets & tags

    @Test("bucket/all")
    func buckets() throws {
        let buckets = try decode([Bucket].self, Fixtures.buckets)

        #expect(buckets.count == 2)
        #expect(buckets[0].code == "DW")
        #expect(buckets[0].color == "#22c55e")
        #expect(buckets[0].deleted == false)
    }

    @Test("bucket/totals keeps rows whose bucket columns are null")
    func bucketTotals() throws {
        let totals = try decode([BucketTotal].self, Fixtures.bucketTotals)

        #expect(totals.count == 2)
        #expect(totals[1].name == nil)
        #expect(totals[1].color == nil)
        #expect(totals[1].totalDuration == 1800)
        // Identifiable is keyed off TimeBucketId, not an "Id" field.
        #expect(totals[1].id == 9)
    }

    @Test("tag/all")
    func tags() throws {
        // Qualified because Swift Testing exports its own `Tag` type.
        let tags = try decode([TimeHex.Tag].self, Fixtures.tags)

        #expect(tags.count == 1)
        #expect(tags[0].code == "focus")
    }

    // MARK: - Entries

    @Test("entry lists tolerate a fractional EndTime")
    func todayEntries() throws {
        let entries = try decode([Entry].self, Fixtures.todayEntries)

        #expect(entries.count == 2)
        #expect(entries[0].tags.count == 1)
        #expect(entries[0].duration == 7200)

        // Entry timestamps are whole-second columns now that entry lists contain real
        // entries only, but seconds computed with Luxon's `toSeconds()` are fractional
        // elsewhere in the API, and decoding those into Int would throw.
        #expect(entries[1].endTime == 1_770_012_345.6789)
        #expect(entries[1].timeBucketId == nil)
        #expect(entries[1].tags.isEmpty)
    }

    @Test("entry start/end convert from epoch seconds")
    func entryDates() throws {
        let entries = try decode([Entry].self, Fixtures.todayEntries)

        #expect(entries[0].startDate == Date(timeIntervalSince1970: 1_770_000_000))
        #expect(entries[0].endDate == Date(timeIntervalSince1970: 1_770_007_200))
    }

    // MARK: - Flow

    @Test("flow/current while running")
    func currentFlowRunning() throws {
        let flow = try decode(CurrentFlow.self, Fixtures.currentFlowRunning)

        #expect(flow.isRunning)
        #expect(flow.timeBucketCode == "DW")
        #expect(flow.duration == 2345.6789)
        // Tags here are bare ids, unlike Entry.tags.
        #expect(flow.tags == [3, 4])
    }

    @Test("flow/current when idle returns an all-null object, not null")
    func currentFlowIdle() throws {
        let flow = try decode(CurrentFlow.self, Fixtures.currentFlowIdle)

        #expect(flow.isRunning == false)
        #expect(flow.id == nil)
        #expect(flow.startDate == nil)
        #expect(flow.elapsed() == nil)
        #expect(flow.tags.isEmpty)
    }

    @Test("elapsed is recomputed from startTime, not the stale server duration")
    func currentFlowElapsed() throws {
        let flow = try decode(CurrentFlow.self, Fixtures.currentFlowRunning)
        let now = Date(timeIntervalSince1970: 1_770_010_600)

        #expect(flow.elapsed(asOf: now) == 600)
    }

    // MARK: - Goals

    @Test("goal/progress")
    func goalProgress() throws {
        let goals = try decode([GoalProgress].self, Fixtures.goalProgress)

        #expect(goals.count == 2)
        #expect(goals[0].status == .incomplete)
        #expect(goals[0].max == nil)
        #expect(goals[0].fractionOfMinimum == 0.5)

        #expect(goals[1].status == .over)
        #expect(goals[1].min == nil)
        // No minimum means there is no ring to fill.
        #expect(goals[1].fractionOfMinimum == nil)
        #expect(goals[1].overrideReason == "Offsite")
    }

    @Test("an unknown goal status decodes instead of failing the response")
    func unknownGoalStatus() throws {
        let json = Fixtures.goalProgress.replacingOccurrences(of: "\"incomplete\"", with: "\"paused\"")
        let goals = try decode([GoalProgress].self, json)

        #expect(goals[0].status == .incomplete)
    }

    @Test("progress toward a minimum is clamped at 1")
    func goalProgressClamped() throws {
        let json = Fixtures.goalProgress.replacingOccurrences(of: "\"Duration\": 3600", with: "\"Duration\": 99999")
        let goals = try decode([GoalProgress].self, json)

        #expect(goals[0].fractionOfMinimum == 1)
    }

    @Test("the asterisk names an override ahead of an added/updated goal")
    func goalAsteriskPrecedence() throws {
        let goals = try decode([GoalProgress].self, Fixtures.goalProgress)

        #expect(goals[0].asteriskReason == nil)
        // The second goal carries both flags; the override wins.
        #expect(goals[1].goalAddedUpdated)
        #expect(goals[1].asteriskReason == "Offsite")
    }

    @Test("a goal added today gets the asterisk with no override")
    func goalAddedUpdatedAsterisk() throws {
        let json = Fixtures.goalProgress
            .replacingOccurrences(of: "\"OverrideId\": null, \"OverrideReason\": null, \"GoalAddedUpdated\": false",
                                  with: "\"OverrideId\": null, \"OverrideReason\": null, \"GoalAddedUpdated\": true")
        let goals = try decode([GoalProgress].self, json)

        #expect(goals[0].asteriskReason == "Goal added or updated this day")
    }

    @Test("a response without GoalAddedUpdated still decodes")
    func goalProgressFromOlderServer() throws {
        let goals = try decode([GoalProgress].self, Fixtures.goalProgressWithoutAddedUpdated)

        #expect(goals.count == 1)
        #expect(goals[0].goalAddedUpdated == false)
        #expect(goals[0].asteriskReason == nil)
    }

    // MARK: - Reporting

    @Test("composite/day")
    func dayComposite() throws {
        let day = try decode(DayComposite.self, Fixtures.dayComposite)

        #expect(day.entries.count == 3)
        #expect(day.dayPercentage == 50)
        #expect(day.trackedTotal == 7200 + 1800 + 900)

        // Only a finished day can produce "fail" — the live endpoints never do.
        #expect(day.goalStatuses[0].status == .fail)
        #expect(day.goalStatuses[0].asteriskReason == "Goal added or updated this day")
    }

    @Test("entries sharing a bucket merge into one doughnut slice, largest first")
    func dayBucketSlices() throws {
        let slices = try decode(DayComposite.self, Fixtures.dayComposite).bucketTotals

        #expect(slices.count == 2)
        #expect(slices[0].bucketId == 1)
        #expect(slices[0].duration == 9000)
        // The hard-deleted bucket keeps its time under one "No bucket" slice.
        #expect(slices[1].bucketId == nil)
        #expect(slices[1].name == "No bucket")
        #expect(slices[1].duration == 900)
    }

    @Test("composite/percentage")
    func dayPercentage() throws {
        #expect(try decode(DayPercentage.self, Fixtures.dayPercentage).percentage == 63.4375)
    }

    @Test("record/days decodes cached, recalculated, and empty days alike")
    func dayRecords() throws {
        let records = try decode([DayRecord].self, Fixtures.dayRecords)

        #expect(records.count == 3)

        // Cached rows carry no status, so met/missed is derived from the bounds.
        #expect(records[0].totalPercentage == 100)
        #expect(records[0].goalStatuses[0].isMet)
        #expect(records[0].goalStatuses[0].asteriskReason == nil)

        #expect(records[1].goalStatuses[0].isMet == false)
        #expect(records[1].goalStatuses[0].asteriskReason == "Travel day")

        // A future day, one with no goals, or one before the first entry:
        // nothing to colour a cell with.
        #expect(records[2].totalPercentage == nil)
        #expect(records[2].hasData == false)
    }

    @Test("a goal with neither bound counts as met")
    func unboundedGoalIsMet() {
        let goal = DayRecordGoal(
            goalId: 1, name: "Anything", code: "ANY", color: "#fff",
            min: nil, max: nil, duration: 0
        )

        #expect(goal.isMet)
    }

    @Test("a deleted goal keeps its duration and loses its detail")
    func deletedGoalInDayRecord() throws {
        let json = Fixtures.dayRecords
            .replacingOccurrences(of: "\"name\": \"Focus time\"", with: "\"name\": null")
            .replacingOccurrences(of: "\"code\": \"FOCUS\"", with: "\"code\": null")
        let records = try decode([DayRecord].self, json)

        #expect(records[0].goalStatuses[0].name == nil)
        #expect(records[0].goalStatuses[0].duration == 7800)
    }

    @Test("entry/heatmap")
    func hourlyHeatmap() throws {
        let heatmap = try decode(HourlyHeatmap.self, Fixtures.hourlyHeatmap)

        #expect(heatmap.hasData)
        #expect(heatmap.bucket(hour: 0)?.name == "Deep Work")
        #expect(heatmap.bucket(hour: 2)?.name == "Meetings")
        // Sunday (dayIndex 0), hour 1.
        #expect(heatmap.bucket(hour: 1, dayIndex: 0)?.id == 1)
        // Nothing logged in that slot.
        #expect(heatmap.bucket(hour: 0, dayIndex: 0) == nil)
        // Out of bounds rather than crashing: the grid isn't always full.
        #expect(heatmap.bucket(hour: 23) == nil)
        #expect(heatmap.bucket(hour: 0, dayIndex: 9) == nil)
    }

    @Test("an untracked range decodes as an empty heatmap, not an error")
    func emptyHeatmap() throws {
        let heatmap = try decode(HourlyHeatmap.self, Fixtures.hourlyHeatmapEmpty)

        #expect(heatmap.hasData == false)
        #expect(heatmap.bucket(hour: 0) == nil)
    }

    // MARK: - Settings & timezone

    @Test("user/settings maps both server enums")
    func settings() throws {
        let settings = try decode(UserSettings.self, Fixtures.settings)

        #expect(settings.entryFillType == .splitTime)
        #expect(settings.goalPercentageCalculationType == .weightPerMinute)
        #expect(settings.emailVerified)
    }

    @Test("user/timezone", arguments: [
        (Fixtures.userTimezone, "America/Chicago" as String?),
        (Fixtures.userTimezoneUnset, nil),
    ])
    func userTimezone(json: String, expected: String?) throws {
        let timezone = try decode(UserTimezone.self, json)

        #expect(timezone.timezoneName == expected)
    }

    @Test("utilities/timezones")
    func timezoneOptions() throws {
        let options = try decode([TimezoneOption].self, Fixtures.timezoneOptions)

        #expect(options.count == 3)
        #expect(options[0].name == "Africa/Abidjan")
    }

    // MARK: - API keys & envelope

    @Test("user/apikeys treats CreatedAt as milliseconds")
    func apiKeys() throws {
        let keys = try decode([ApiKey].self, Fixtures.apiKeys)

        #expect(keys[0].permission == .edit)
        #expect(keys[1].permission == .readOnly)
        // 1770000000000ms is 1770000000s — read as seconds this would land in the year 58,000.
        #expect(keys[0].createdDate == Date(timeIntervalSince1970: 1_770_000_000))
    }

    @Test("ActionResult carrying a payload")
    func actionResultWithPayload() throws {
        let result = try decode(ActionResult<NewApiKey>.self, Fixtures.deviceTokenSuccess)

        #expect(result.success)
        #expect(result.responseObject?.id == 4)
        #expect(result.responseObject?.key == "6f1c2e...-uuid")
        #expect(result.isRateLimited == false)
    }

    @Test("ActionResult with a null ResponseObject")
    func actionResultNull() throws {
        let result = try decode(ActionResult<NoResponseObject>.self, Fixtures.actionResultNull)

        #expect(result.success)
        #expect(result.responseObject == nil)
        #expect(result.message == "API key deleted")
    }

    @Test("a failed sign-in is a decodable success response, not an error")
    func actionResultFailure() throws {
        let result = try decode(ActionResult<NewApiKey>.self, Fixtures.deviceTokenBadCredentials)

        #expect(result.success == false)
        #expect(result.responseObject == nil)
        #expect(result.isRateLimited == false)
    }

    @Test("rate limiting is detectable from the message")
    func actionResultRateLimited() throws {
        let result = try decode(ActionResult<NewApiKey>.self, Fixtures.deviceTokenRateLimited)

        #expect(result.success == false)
        #expect(result.isRateLimited)
    }
}
