import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createGoal, createUser } from "../helpers/factories";

/**
 * The account's "Entry Day Ownership" setting (`settings.entry_fill_type`,
 * the settings page's "The day the entry starts during" / "Split the entry
 * across the days") is meant to decide which day an entry that crosses
 * midnight counts towards. `ImportService` says so in as many words
 * ("Reporting applies entry_fill_type").
 *
 * Bug hunt 2026-11-30 (TST-1): only `EntryService.getTodayEntries` reads it.
 * The day's goal percentage (`PercentageService.calculateDayPercentageFromRange`,
 * behind `DayRecordService` and the month calendar) and the bucket totals
 * report (`ReportService.getBucketTotals`) always attribute by end time, so
 * an account set to "start" or "split" sees a 22:00-02:00 entry under the
 * wrong day everywhere except the today list.
 *
 * These tests state the expected behaviour and fail on the base commit.
 */

const ZONE = "America/New_York";
/** 22:00 on Tuesday 2023-11-14 to 02:00 on Wednesday 2023-11-15, New York. */
const START = DateTime.fromISO("2023-11-14T22:00:00", { zone: ZONE }).toSeconds();
const END = DateTime.fromISO("2023-11-15T02:00:00", { zone: ZONE }).toSeconds();
const HOUR = 3600;

async function setUp(entryFillType: "end_time" | "start_time" | "split_time") {
	const user = await createUser({ timezone: ZONE, entryFillType });
	const bucketId = await createBucket(user.id);
	await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 4 * HOUR, maximum: null }] });
	await createEntry(user.id, { bucketId, startTime: START, endTime: END });
	// An earlier entry in a bucket no goal counts, so neither day under test
	// is "before the account's first entry" (which reports no record at all).
	const otherBucket = await createBucket(user.id);
	await createEntry(user.id, { bucketId: otherBucket, startTime: START - 7 * 24 * HOUR, endTime: START - 7 * 24 * HOUR + 60 });
	return { user, bucketId };
}

function day(iso: string) {
	return DateTime.fromISO(iso, { zone: ZONE });
}

describe("entry day ownership in reports (TST-1)", () => {
	const dayRecordService = resolve("dayRecordService");
	const reportService = resolve("reportService");

	it("end_time (control): the whole entry counts on the day it ends", async () => {
		const { user } = await setUp("end_time");

		expect((await dayRecordService.getDayRecord(user.id, day("2023-11-14"))).goalStatuses[0]?.duration).toBe(0);
		expect((await dayRecordService.getDayRecord(user.id, day("2023-11-15"))).goalStatuses[0]?.duration).toBe(4 * HOUR);
	});

	it("start_time: the goal duration of the start day includes the whole entry", async () => {
		const { user } = await setUp("start_time");

		const startDay = await dayRecordService.getDayRecord(user.id, day("2023-11-14"));
		const endDay = await dayRecordService.getDayRecord(user.id, day("2023-11-15"));

		expect(startDay.goalStatuses[0]?.duration).toBe(4 * HOUR);
		expect(endDay.goalStatuses[0]?.duration).toBe(0);
	});

	it("split_time: each day's goal duration holds only its own part of the entry", async () => {
		const { user } = await setUp("split_time");

		const startDay = await dayRecordService.getDayRecord(user.id, day("2023-11-14"));
		const endDay = await dayRecordService.getDayRecord(user.id, day("2023-11-15"));

		expect(startDay.goalStatuses[0]?.duration).toBe(2 * HOUR);
		expect(endDay.goalStatuses[0]?.duration).toBe(2 * HOUR);
	});

	it("start_time: the bucket totals report files the entry under the day it started", async () => {
		const { user, bucketId } = await setUp("start_time");

		const startDay = await reportService.getBucketTotals(user.id, "2023-11-14", "2023-11-14");

		expect(startDay.find((total) => total.TimeBucketId === bucketId)?.TotalDuration).toBe(4 * HOUR);
	});

	it("split_time: the bucket totals report gives each day its own part", async () => {
		const { user, bucketId } = await setUp("split_time");

		const startDay = await reportService.getBucketTotals(user.id, "2023-11-14", "2023-11-14");
		const endDay = await reportService.getBucketTotals(user.id, "2023-11-15", "2023-11-15");

		expect(Number(startDay.find((total) => total.TimeBucketId === bucketId)?.TotalDuration ?? 0)).toBe(2 * HOUR);
		expect(Number(endDay.find((total) => total.TimeBucketId === bucketId)?.TotalDuration ?? 0)).toBe(2 * HOUR);
	});
});
