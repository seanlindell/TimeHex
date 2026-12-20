import { afterEach, describe, expect, it, vi } from "vitest";
import { DateTime } from "luxon";
import { getDb } from "~~/shared/db";
import { userTimezoneHistory } from "~~/shared/db/schema";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createFlow, createGoal, createUser, timezoneIdFor } from "../helpers/factories";
import { newEntryRange } from "~~/app/utils/newEntryRange";

const HOUR = 3600;
const sec = (iso: string) => Math.floor(DateTime.fromISO(iso, { zone: "utc" }).toSeconds());

describe("day views and today's views follow timezone history (#270)", () => {
	const dayRecordService = resolve("dayRecordService");
	const compositeService = resolve("compositeService");
	const percentageService = resolve("percentageService");
	const goalService = resolve("goalService");
	const entryService = resolve("entryService");
	const suggestionService = resolve("suggestionService");
	const reportService = resolve("reportService");
	const timezoneService = resolve("timezoneService");

	afterEach(() => {
		vi.useRealTimers();
	});

	it("agrees across day page, live percentage, entry summary, bucket totals and month report on a past day in an earlier zone", async () => {
		// Account was in America/Los_Angeles in March, then moved to America/New_York in June.
		const user = await createUser({ timezone: "America/New_York", percentageCalculationType: "weight_per_minute" });
		await getDb().insert(userTimezoneHistory).values([
			{ user_id: user.id, timezone_id: await timezoneIdFor("America/Los_Angeles"), changed_at: 0, changed_by: "signup" },
			{ user_id: user.id, timezone_id: user.timezoneId, changed_at: sec("2026-06-01T00:00:00Z"), changed_by: "travel" },
		]);

		const bucketId = await createBucket(user.id);
		await createGoal(user.id, {
			bucketIds: [bucketId],
			ranges: [{ minimum: 2 * HOUR, maximum: null }],
			periodStart: sec("2026-03-01T00:00:00Z"),
		});

		// 2026-03-10 22:30–23:30 PDT = 2026-03-11 05:30–06:30 UTC (01:30–02:30 EDT in New York).
		// In LA history this belongs to 2026-03-10; in current NY settings it would move to 2026-03-11.
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-03-11T05:30:00Z"),
			endTime: sec("2026-03-11T06:30:00Z"),
			description: "Late LA evening",
		});
		// Also seed an entry ending exactly at LA midnight (2026-03-11 00:00 PDT = 07:00Z): still March 10.
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-03-11T06:30:00Z"),
			endTime: sec("2026-03-11T07:00:00Z"),
			description: "Ends at LA midnight",
		});
		// Entry starting at LA midnight (07:00Z–07:30Z): belongs to March 11.
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-03-11T07:00:00Z"),
			endTime: sec("2026-03-11T07:30:00Z"),
			description: "Starts at LA midnight",
		});

		const records = await dayRecordService.getDayRecordsForRange(user.id, "2026-03-10", "2026-03-11");
		const mar10Composite = await compositeService.getDayComposite(user.id, "2026-03-10");
		const mar11Composite = await compositeService.getDayComposite(user.id, "2026-03-11");
		const mar10Pct = await percentageService.calculateDayPercentage(user.id, DateTime.fromISO("2026-03-10", { zone: "utc" }));
		const mar11Pct = await percentageService.calculateDayPercentage(user.id, DateTime.fromISO("2026-03-11", { zone: "utc" }));
		const mar10Summary = await entryService.getSummaryEntries(user.id, { date: "2026-03-10" });
		const mar11Summary = await entryService.getSummaryEntries(user.id, { date: "2026-03-11" });
		const mar10Totals = await reportService.getBucketTotals(user.id, "2026-03-10", "2026-03-10");
		const mar11Totals = await reportService.getBucketTotals(user.id, "2026-03-11", "2026-03-11");

		// March 10 owns 1.5h = 5400s (75% of 2h); March 11 owns 0.5h = 1800s (25% of 2h).
		expect(records[0]!.goalStatuses[0]!.duration).toBe(5400);
		expect(records[1]!.goalStatuses[0]!.duration).toBe(1800);
		expect(mar10Composite.goalStatuses[0]!.duration).toBe(5400);
		expect(mar11Composite.goalStatuses[0]!.duration).toBe(1800);
		expect(mar10Composite.dayPercentage).toBe(records[0]!.totalPercentage);
		expect(mar11Composite.dayPercentage).toBe(records[1]!.totalPercentage);
		expect(mar10Pct).toBe(records[0]!.totalPercentage);
		expect(mar11Pct).toBe(records[1]!.totalPercentage);
		expect(mar10Composite.entries.map((entry) => entry.description)).toEqual(["Late LA evening", "Ends at LA midnight"]);
		expect(mar11Composite.entries.map((entry) => entry.description)).toEqual(["Starts at LA midnight"]);
		expect(mar10Summary.map((entry) => entry.Description)).toEqual(["Late LA evening", "Ends at LA midnight"]);
		expect(mar11Summary.map((entry) => entry.Description)).toEqual(["Starts at LA midnight"]);
		expect(mar10Totals[0]!.TotalDuration).toBe(5400);
		expect(mar11Totals[0]!.TotalDuration).toBe(1800);
	});

	it.each([
		["end_time", 0, 2 * HOUR],
		["start_time", 2 * HOUR, 0],
		["split_time", HOUR, HOUR],
	] as const)("applies %s at the historical midnight rather than the current zone's midnight", async (entryFillType, onMar10, onMar11) => {
		// Account was in Asia/Tokyo in March, then moved to America/New_York in June.
		const user = await createUser({ timezone: "America/New_York", entryFillType, percentageCalculationType: "weight_per_minute" });
		await getDb().insert(userTimezoneHistory).values([
			{ user_id: user.id, timezone_id: await timezoneIdFor("Asia/Tokyo"), changed_at: 0, changed_by: "signup" },
			{ user_id: user.id, timezone_id: user.timezoneId, changed_at: sec("2026-06-01T00:00:00Z"), changed_by: "travel" },
		]);

		const bucketId = await createBucket(user.id);
		await createGoal(user.id, {
			bucketIds: [bucketId],
			ranges: [{ minimum: 2 * HOUR, maximum: null }],
			periodStart: sec("2026-03-01T00:00:00Z"),
		});

		// Earlier entry so March 10 is reportable even under end_time.
		const otherBucket = await createBucket(user.id);
		await createEntry(user.id, { bucketId: otherBucket, startTime: sec("2026-03-09T00:00:00Z"), endTime: sec("2026-03-09T00:10:00Z") });

		// Crosses Tokyo midnight: 2026-03-10 23:00 JST (14:00Z) to 2026-03-11 01:00 JST (16:00Z).
		// In New York (EDT, UTC-4), that is 10:00–12:00 on 2026-03-10 (doesn't cross NY midnight at all).
		const start = sec("2026-03-10T14:00:00Z");
		const end = sec("2026-03-10T16:00:00Z");
		await createEntry(user.id, { bucketId, startTime: start, endTime: end });

		const records = await dayRecordService.getDayRecordsForRange(user.id, "2026-03-10", "2026-03-11");
		const mar10Composite = await compositeService.getDayComposite(user.id, "2026-03-10");
		const mar11Composite = await compositeService.getDayComposite(user.id, "2026-03-11");
		const mar10Summary = await entryService.getSummaryEntries(user.id, { date: "2026-03-10" });
		const mar11Summary = await entryService.getSummaryEntries(user.id, { date: "2026-03-11" });

		expect(records[0]!.goalStatuses[0]!.duration).toBe(onMar10);
		expect(records[1]!.goalStatuses[0]!.duration).toBe(onMar11);
		expect(mar10Composite.goalStatuses[0]!.duration).toBe(onMar10);
		expect(mar11Composite.goalStatuses[0]!.duration).toBe(onMar11);
		expect(mar10Composite.entries.reduce((sum, entry) => sum + entry.owned_end_time - entry.owned_start_time, 0)).toBe(onMar10);
		expect(mar11Composite.entries.reduce((sum, entry) => sum + entry.owned_end_time - entry.owned_start_time, 0)).toBe(onMar11);
		expect(mar10Summary.reduce((sum, entry) => sum + entry.OwnedEndTime - entry.OwnedStartTime, 0)).toBe(onMar10);
		expect(mar11Summary.reduce((sum, entry) => sum + entry.OwnedEndTime - entry.OwnedStartTime, 0)).toBe(onMar11);
	});

	it.each([
		// Entry 01:00–02:00 EDT (1h) + timer started 23:00 EDT prev day running to 13:00 PDT (17h total, 16h since NY midnight).
		["end_time", HOUR + 17 * HOUR],
		["start_time", HOUR],
		["split_time", HOUR + 16 * HOUR],
	] as const)("keeps all live today views and running timer in agreement after a same-day timezone change (%s)", async (entryFillType, expectedDuration) => {
		// Day starts 2026-06-10 00:00 EDT (04:00Z). At 18:00Z (14:00 EDT / 11:00 PDT), account switches to LA.
		// Now is 2026-06-10 20:00Z (13:00 PDT).
		vi.useFakeTimers({ toFake: ["Date"], now: sec("2026-06-10T20:00:00Z") * 1000 });

		const user = await createUser({ timezone: "America/Los_Angeles", entryFillType, percentageCalculationType: "weight_per_minute" });
		await getDb().insert(userTimezoneHistory).values([
			{ user_id: user.id, timezone_id: await timezoneIdFor("America/New_York"), changed_at: 0, changed_by: "signup" },
			{ user_id: user.id, timezone_id: user.timezoneId, changed_at: sec("2026-06-10T18:00:00Z"), changed_by: "travel" },
		]);

		const bucketId = await createBucket(user.id);
		await createGoal(user.id, {
			bucketIds: [bucketId],
			ranges: [{ minimum: 20 * HOUR, maximum: null }],
			periodStart: sec("2026-06-01T00:00:00Z"),
		});

		// Morning entry 01:00–02:00 EDT = 05:00Z–06:00Z (would be 2026-06-09 22:00–23:00 PDT in LA!).
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-06-10T05:00:00Z"),
			endTime: sec("2026-06-10T06:00:00Z"),
			description: "Early NY morning",
		});
		// Running timer started 2026-06-09 23:00 EDT (03:00Z), 1h before NY midnight (04:00Z).
		await createFlow(user.id, { bucketId, startTime: sec("2026-06-10T03:00:00Z") });

		const record = await dayRecordService.getDayRecordsForRange(user.id, "2026-06-10", "2026-06-10");
		const composite = await compositeService.getDayComposite(user.id, "2026-06-10");
		const todayPct = await percentageService.getTodayPercentage(user.id);
		const todayGoals = await percentageService.getTodayGoalStatuses(user.id);
		const series = await percentageService.getTodayGoalCompletionSeries(user.id);
		const recent = await percentageService.getRecentDayPercentages(user.id);
		const goalProgress = await goalService.getProgress(user.id);
		const todayEntries = await entryService.getTodayEntries(user.id);
		const summaryEntries = await entryService.getSummaryEntries(user.id, {});
		const whatNext = await suggestionService.getWhatNext(user.id, 30);

		const expectedPct = (expectedDuration / (20 * HOUR)) * 100;
		expect(record[0]!.goalStatuses[0]!.duration).toBe(expectedDuration);
		expect(composite.goalStatuses[0]!.duration).toBe(expectedDuration);
		expect(todayGoals[0]!.duration).toBe(expectedDuration);
		expect(goalProgress[0]!.Duration).toBe(expectedDuration);
		expect(whatNext.Goals[0]!.Duration).toBe(expectedDuration);

		expect(composite.dayPercentage).toBeCloseTo(expectedPct, 6);
		expect(todayPct).toBeCloseTo(expectedPct, 6);
		expect(series.at(-1)!.Completion).toBeCloseTo(expectedPct, 2);
		expect(series[0]!.Time).toBe("00:00");
		expect(whatNext.CurrentPercentage).toBeCloseTo(expectedPct, 2);
		expect(recent.at(-1)!.percentage).toBe(`${expectedPct.toFixed(0)}%`);

		// Morning entry in NY is present in today's entry list and default summary.
		expect(todayEntries.map((entry) => entry.Description)).toEqual(["Early NY morning"]);
		expect(summaryEntries.map((entry) => entry.Description)).toEqual(["Early NY morning"]);
		expect(composite.entries.map((entry) => entry.description)).toEqual(["Early NY morning"]);
	});

	it("keeps all server today views on the open reporting date after a westward date-line crossing", async () => {
		// Account starts in Asia/Tokyo (UTC+9), then switches to America/Los_Angeles (UTC-7 PDT) at 2026-03-10T16:00:00Z.
		// At 16:00Z, Tokyo is already 2026-03-11 01:00 JST (so March 11 opened at 2026-03-10T15:00:00Z),
		// while Los Angeles is 2026-03-10 09:00 PDT. Under first-crossing, March 11 stays open for 40h
		// until 2026-03-12 00:00 PDT (2026-03-12T07:00:00Z).
		// Now is 2026-03-10T18:00:00Z (2026-03-10 11:00 PDT in LA, reporting date 2026-03-11).
		vi.useFakeTimers({ toFake: ["Date"], now: sec("2026-03-10T18:00:00Z") * 1000 });

		const user = await createUser({ timezone: "America/Los_Angeles", percentageCalculationType: "weight_per_minute" });
		await getDb().insert(userTimezoneHistory).values([
			{ user_id: user.id, timezone_id: await timezoneIdFor("Asia/Tokyo"), changed_at: 0, changed_by: "signup" },
			{ user_id: user.id, timezone_id: user.timezoneId, changed_at: sec("2026-03-10T16:00:00Z"), changed_by: "travel" },
		]);

		const bucketId = await createBucket(user.id);
		await createGoal(user.id, {
			bucketIds: [bucketId],
			ranges: [{ minimum: 4 * HOUR, maximum: null }],
			periodStart: sec("2026-03-01T00:00:00Z"),
		});
		// Entry logged on March 10 in Tokyo before March 10 closed (2026-03-10 12:00–13:00 JST = 03:00Z–04:00Z).
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-03-10T03:00:00Z"),
			endTime: sec("2026-03-10T04:00:00Z"),
			description: "Tokyo March 10",
		});
		// Entry logged after landing in LA (2026-03-10T16:30Z–17:30Z): filed under open reporting date 2026-03-11.
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-03-10T16:30:00Z"),
			endTime: sec("2026-03-10T17:30:00Z"),
			description: "LA post-landing",
		});
		// Running timer since 17:30Z (30 min elapsed): counts on 2026-03-11.
		await createFlow(user.id, { bucketId, startTime: sec("2026-03-10T17:30:00Z") });

		const records = await dayRecordService.getDayRecordsForRange(user.id, "2026-03-10", "2026-03-11");
		const mar11Composite = await compositeService.getDayComposite(user.id, "2026-03-11");
		const todayPct = await percentageService.getTodayPercentage(user.id);
		const todayGoals = await percentageService.getTodayGoalStatuses(user.id);
		const series = await percentageService.getTodayGoalCompletionSeries(user.id);
		const recent = await percentageService.getRecentDayPercentages(user.id);
		const goalProgress = await goalService.getProgress(user.id);
		const todayEntries = await entryService.getTodayEntries(user.id);
		const summaryEntries = await entryService.getSummaryEntries(user.id, {});
		const whatNext = await suggestionService.getWhatNext(user.id, 30);

		const expectedDuration = 5400; // 1h stored + 30m running timer
		const expectedPct = (expectedDuration / (4 * HOUR)) * 100; // 37.5%

		// March 10 (closed in Tokyo) has 1h (25%); March 11 (open 40h day) has 1.5h (37.5%).
		expect(records[0]!.goalStatuses[0]!.duration).toBe(HOUR);
		expect(records[1]!.goalStatuses[0]!.duration).toBe(expectedDuration);
		expect(mar11Composite.goalStatuses[0]!.duration).toBe(expectedDuration);
		expect(todayGoals[0]!.duration).toBe(expectedDuration);
		expect(goalProgress[0]!.Duration).toBe(expectedDuration);
		expect(whatNext.Goals[0]!.Duration).toBe(expectedDuration);

		expect(mar11Composite.dayPercentage).toBeCloseTo(expectedPct, 6);
		expect(todayPct).toBeCloseTo(expectedPct, 6);
		expect(series.at(-1)!.Completion).toBeCloseTo(expectedPct, 2);
		expect(whatNext.CurrentPercentage).toBeCloseTo(expectedPct, 2);

		// Watch 7-day list ends on reporting date 03/11 (38%) with closed 03/10 before it (25%).
		expect(recent.at(-2)).toMatchObject({ date: "03/10", percentage: "25%" });
		expect(recent.at(-1)).toMatchObject({ date: "03/11", percentage: "38%" });

		expect(todayEntries.map((entry) => entry.Description)).toEqual(["LA post-landing"]);
		expect(summaryEntries.map((entry) => entry.Description)).toEqual(["LA post-landing"]);
		expect(mar11Composite.entries.map((entry) => entry.description)).toEqual(["LA post-landing"]);
	});

	it("handles DST spring-forward (23h) and fall-back (25h) consistently across all day views", async () => {
		const user = await createUser({ timezone: "America/New_York", percentageCalculationType: "weight_per_minute" });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, {
			bucketIds: [bucketId],
			ranges: [{ minimum: 2 * HOUR, maximum: null }],
			periodStart: sec("2026-01-01T00:00:00Z"),
		});

		// Spring-forward: 2026-03-08 (EST -> EDT at 02:00). Day is 05:00Z to 04:00Z+1 (23h).
		// Entry ending at 23:30 EDT = 2026-03-09T03:30Z belongs to 2026-03-08.
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-03-09T02:30:00Z"),
			endTime: sec("2026-03-09T03:30:00Z"),
			description: "Spring late",
		});
		// Fall-back: 2026-11-01 (EDT -> EST at 02:00). Day is 04:00Z to 05:00Z+1 (25h).
		// Entry ending at 23:30 EST = 2026-11-02T04:30Z belongs to 2026-11-01.
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-11-02T03:30:00Z"),
			endTime: sec("2026-11-02T04:30:00Z"),
			description: "Fall late",
		});

		for (const [date, nextDate, label] of [
			["2026-03-08", "2026-03-09", "Spring late"],
			["2026-11-01", "2026-11-02", "Fall late"],
		] as const) {
			const records = await dayRecordService.getDayRecordsForRange(user.id, date, nextDate);
			const composite = await compositeService.getDayComposite(user.id, date);
			const nextComposite = await compositeService.getDayComposite(user.id, nextDate);
			const summary = await entryService.getSummaryEntries(user.id, { date });

			expect(records[0]!.goalStatuses[0]!.duration).toBe(HOUR);
			expect(records[1]!.goalStatuses[0]!.duration).toBe(0);
			expect(composite.goalStatuses[0]!.duration).toBe(HOUR);
			expect(nextComposite.goalStatuses[0]!.duration).toBe(0);
			expect(composite.dayPercentage).toBe(records[0]!.totalPercentage);
			expect(summary.map((entry) => entry.Description)).toEqual([label]);
		}
	});

	it("ends a skipped-midnight day at the next day's 00:00, not 01:00 (#265)", async () => {
		// America/Santiago springs forward from 2026-09-05 23:59:59 -04 to 2026-09-06 01:00:00 -03.
		// 2026-09-06 is [Sep 6 01:00 -03 (04:00Z), Sep 7 00:00 -03 (03:00Z)) — 23 hours.
		// An entry at Sep 7 00:15–00:45 -03 (03:15Z–03:45Z) belongs ONLY to 2026-09-07.
		const user = await createUser({ timezone: "America/Santiago", percentageCalculationType: "weight_per_minute" });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, {
			bucketIds: [bucketId],
			ranges: [{ minimum: HOUR, maximum: null }],
			periodStart: sec("2026-09-01T00:00:00Z"),
		});
		// Seed an entry on Sep 6 morning so Sep 6 is reportable.
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-09-06T12:00:00Z"),
			endTime: sec("2026-09-06T12:30:00Z"),
			description: "Sep 6 morning",
		});
		// Entry in the 00:00–01:00 hour of Sep 7: singleDayTimeStamps double-counted this on Sep 6.
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-09-07T03:15:00Z"),
			endTime: sec("2026-09-07T03:45:00Z"),
			description: "Sep 7 early",
		});

		const records = await dayRecordService.getDayRecordsForRange(user.id, "2026-09-06", "2026-09-07");
		const sep6Composite = await compositeService.getDayComposite(user.id, "2026-09-06");
		const sep7Composite = await compositeService.getDayComposite(user.id, "2026-09-07");
		const sep6Pct = await percentageService.calculateDayPercentage(user.id, DateTime.fromISO("2026-09-06", { zone: "utc" }));
		const sep6Summary = await entryService.getSummaryEntries(user.id, { date: "2026-09-06" });
		const sep7Summary = await entryService.getSummaryEntries(user.id, { date: "2026-09-07" });

		expect(records[0]!.goalStatuses[0]!.duration).toBe(1800);
		expect(records[1]!.goalStatuses[0]!.duration).toBe(1800);
		expect(sep6Composite.goalStatuses[0]!.duration).toBe(1800);
		expect(sep7Composite.goalStatuses[0]!.duration).toBe(1800);
		expect(sep6Composite.dayPercentage).toBe(50);
		expect(sep6Pct).toBe(50);
		expect(sep6Summary.map((entry) => entry.Description)).toEqual(["Sep 6 morning"]);
		expect(sep7Summary.map((entry) => entry.Description)).toEqual(["Sep 7 early"]);

		// Also check today's live views while "now" is 2026-09-06 23:45 -03 (02:45Z on Sep 7):
		// only 15 minutes (900s) remain in Sep 6, and Sep 7's entry must not bleed into today.
		vi.useFakeTimers({ toFake: ["Date"], now: sec("2026-09-07T02:45:00Z") * 1000 });
		const todayEntries = await entryService.getTodayEntries(user.id);
		const goalProgress = await goalService.getProgress(user.id);
		const todayGoals = await percentageService.getTodayGoalStatuses(user.id);
		const todayPct = await percentageService.getTodayPercentage(user.id);
		const whatNext = await suggestionService.getWhatNext(user.id, 30);

		expect(todayEntries.map((entry) => entry.Description)).toEqual(["Sep 6 morning"]);
		expect(goalProgress[0]!.Duration).toBe(1800);
		expect(todayGoals[0]!.duration).toBe(1800);
		expect(todayPct).toBe(50);
		expect(whatNext.SecondsLeftToday).toBe(900);
		expect(whatNext.WindowSeconds).toBe(900);
		expect(whatNext.EndsAtMidnight).toBe(true);
		expect(whatNext.Goals[0]!.Duration).toBe(1800);

		// Entry form bounds from the server match the 23h skipped-midnight day.
		const bounds = await timezoneService.getDayBounds(user.id, "2026-09-06");
		expect(bounds).toEqual({
			DayStart: sec("2026-09-06T04:00:00Z"),
			NextDayStart: sec("2026-09-07T03:00:00Z"),
			Morning: sec("2026-09-06T12:00:00Z"),
		});
		// An entry ending at 23:30 -03 gets 23:30–00:00 (30m), stopping at Sep 7 00:00, not 01:00.
		const range = newEntryRange({
			dayStart: bounds!.DayStart,
			dayEnd: bounds!.NextDayStart,
			morning: bounds!.Morning,
			now: sec("2026-09-10T12:00:00Z"),
			entries: [{ startTime: sec("2026-09-07T01:30:00Z"), endTime: sec("2026-09-07T02:30:00Z") }],
		});
		expect(range).toEqual({ startTime: sec("2026-09-07T02:30:00Z"), endTime: sec("2026-09-07T03:00:00Z") });
	});

	it("returns historical server day bounds so the entry form lands inside a past day's zone", async () => {
		const user = await createUser({ timezone: "America/New_York" });
		await getDb().insert(userTimezoneHistory).values([
			{ user_id: user.id, timezone_id: await timezoneIdFor("Asia/Tokyo"), changed_at: 0, changed_by: "signup" },
			{ user_id: user.id, timezone_id: user.timezoneId, changed_at: sec("2026-06-01T00:00:00Z"), changed_by: "travel" },
		]);

		const bounds = await timezoneService.getDayBounds(user.id, "2026-03-10");
		expect(bounds).toEqual({
			DayStart: sec("2026-03-09T15:00:00Z"),
			NextDayStart: sec("2026-03-10T15:00:00Z"),
			Morning: sec("2026-03-10T00:00:00Z"),
		});
		const range = newEntryRange({
			dayStart: bounds!.DayStart,
			dayEnd: bounds!.NextDayStart,
			morning: bounds!.Morning,
			now: sec("2026-06-10T12:00:00Z"),
			entries: [],
		});
		// 09:00–10:00 JST on 2026-03-10 (strictly inside Tokyo's March 10).
		expect(range).toEqual({ startTime: sec("2026-03-10T00:00:00Z"), endTime: sec("2026-03-10T01:00:00Z") });
	});
});
