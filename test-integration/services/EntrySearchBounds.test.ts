import { describe, it, expect, beforeEach } from "vitest";
import { DateTime } from "luxon";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createTag, createUser, timezoneIdFor, type TestUser } from "../helpers/factories";
import type { EntrySearchInput } from "~~/app/utils/server/services/interfaces/IEntryService";
import {
	DEFAULT_ENTRY_QUERY_MAX_DURATION,
	DEFAULT_ENTRY_QUERY_MIN_DURATION,
	defaultEntryQueryRange,
} from "~~/app/utils/entryQueryDefaults";

/**
 * Regression tests for entry query bounds, LIKE escaping, and tag deduplication
 * (GOAL-4, TST-3, COR-4, COR-9, API-9).
 */

const ZONE = "America/New_York";
const HOUR = 3600;
const MONTH = DateTime.fromISO("2023-11-01T00:00:00", { zone: ZONE });

function ny(iso: string): number {
	return DateTime.fromISO(iso, { zone: ZONE }).toSeconds();
}

function pageDefaultsFor(month: DateTime): EntrySearchInput {
	return {
		...defaultEntryQueryRange(month),
		minDuration: DEFAULT_ENTRY_QUERY_MIN_DURATION,
		maxDuration: DEFAULT_ENTRY_QUERY_MAX_DURATION,
		bucketIds: [],
		description: null,
		tagIds: [],
		matchRule: "bucket_or_all_tags",
	};
}

describe("entry query search bounds, escaping, and deduplication", () => {
	const entryService = resolve("entryService");
	const reportService = resolve("reportService");
	const timezoneRepository = resolve("timezoneRepository");
	const tagRepository = resolve("tagRepository");

	let user: TestUser;
	let bucketId: number;

	beforeEach(async () => {
		user = await createUser({ timezone: ZONE });
		bucketId = await createBucket(user.id);
	});

	it("loads tags beyond the PostgreSQL bind limit without duplicating repeated ids", async () => {
		const entryId = await createEntry(user.id, { bucketId, startTime: 100, endTime: 200 });
		const tagId = await createTag(user.id);
		await tagRepository.createEntryTags(entryId, [tagId]);

		const ids = Array.from({ length: 65_535 }, (_, i) => -i - 1);
		const rows = await tagRepository.getTagDetailsForEntryIds([...ids, entryId, entryId]);
		expect(rows).toEqual([expect.objectContaining({ entry_id: entryId, tag_id: tagId })]);
	});

	describe("duration and time bounds (GOAL-4, TST-3, COR-4)", () => {
		it("GOAL-4: an entry lasting exactly the minimum duration matches 'Min Duration'", async () => {
			await createEntry(user.id, { bucketId, startTime: ny("2026-11-10T09:00"), endTime: ny("2026-11-10T10:00") });

			const result = await entryService.searchEntries(user.id, {
				startTime: ny("2026-11-01T00:00"),
				endTime: ny("2026-12-01T00:00"),
				minDuration: HOUR,
				maxDuration: 23 * HOUR + 59 * 60 + 59,
				bucketIds: [],
				description: null,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			});

			expect(result.EntryCount).toBe(1);
		});

		it("matches an entry lasting exactly the maximum duration", async () => {
			await createEntry(user.id, { bucketId, startTime: ny("2026-11-10T09:00"), endTime: ny("2026-11-10T11:00") });

			const result = await entryService.searchEntries(user.id, {
				startTime: ny("2026-11-01T00:00"),
				endTime: ny("2026-12-01T00:00"),
				minDuration: HOUR,
				maxDuration: 2 * HOUR,
				bucketIds: [],
				description: null,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			});

			expect(result.EntryCount).toBe(1);
		});

		it("COR-4: includes an entry ending at the supplied upper time bound (month's final whole second)", async () => {
			const deletedBucketId = await createBucket(user.id, { deleted: true });
			const startTime = ny("2024-04-01T00:00");
			const endTime = ny("2024-04-30T23:59:59");
			const entryId = await createEntry(user.id, { bucketId: deletedBucketId, startTime: endTime - HOUR, endTime });

			const result = await entryService.searchEntries(user.id, {
				startTime,
				endTime,
				minDuration: 0,
				maxDuration: 23 * HOUR + 59 * 60 + 59,
				bucketIds: [],
				description: null,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			});
			const totals = await reportService.getBucketTotals(user.id, "2024-04-01", "2024-04-30");

			expect(totals).toEqual([expect.objectContaining({ TimeBucketId: deletedBucketId, TotalDuration: HOUR })]);
			expect(result.Query.map((entry) => entry.Id)).toEqual([entryId]);
		});

		it("TST-3: finds an entry that ends at the month's last midnight (half-open on next month's start)", async () => {
			const nextMonthStart = MONTH.startOf("month").plus({ months: 1 }).toSeconds();
			const id = await createEntry(user.id, { bucketId, startTime: nextMonthStart - HOUR, endTime: nextMonthStart });
			// An entry ending at the previous month's closing midnight belongs to October, not November.
			const monthStart = MONTH.startOf("month").toSeconds();
			await createEntry(user.id, { bucketId, startTime: monthStart - HOUR, endTime: monthStart });

			const result = await entryService.searchEntries(user.id, pageDefaultsFor(MONTH));

			expect(result.Query.map((entry) => entry.Id)).toEqual([id]);
		});

		it("TST-3: finds a 26-hour entry inside the month using the page's default filters", async () => {
			const start = MONTH.plus({ days: 9, hours: 20 }).toSeconds();
			const id = await createEntry(user.id, { bucketId, startTime: start, endTime: start + 26 * HOUR });

			const result = await entryService.searchEntries(user.id, pageDefaultsFor(MONTH));

			expect(result.Query.map((entry) => entry.Id)).toContain(id);
		});

		it("GOAL-4: the default query totals the same time as ReportService.getBucketTotals when an entry runs past a day", async () => {
			const nov2026 = DateTime.fromISO("2026-11-15T12:00:00", { zone: ZONE }).toSeconds();
			await createEntry(user.id, { bucketId, startTime: ny("2026-11-10T09:00"), endTime: ny("2026-11-11T10:00") });
			await createEntry(user.id, { bucketId, startTime: ny("2026-11-12T09:00"), endTime: ny("2026-11-12T10:00") });

			const defaultRange = await reportService.getMonthQueryRange(user.id, undefined, nov2026);
			const totals = await reportService.getBucketTotals(user.id, "2026-11-01", "2026-11-30");
			const query = await entryService.searchEntries(user.id, {
				startTime: defaultRange.StartTime,
				endTime: defaultRange.EndTime,
				minDuration: DEFAULT_ENTRY_QUERY_MIN_DURATION,
				maxDuration: DEFAULT_ENTRY_QUERY_MAX_DURATION,
				bucketIds: [],
				description: null,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			});

			expect(totals[0]!.TotalDuration).toBe(26 * HOUR);
			expect(query.TotalDuration).toBe(totals[0]!.TotalDuration);
		});

		it("matches ReportService.getBucketTotals across a repeated midnight (America/Havana) with no gap between consecutive months", async () => {
			const havanaUser = await createUser({ timezone: "America/Havana" });
			const havanaBucket = await createBucket(havanaUser.id);
			// On 2026-11-01 in America/Havana, midnight repeats: 04:00Z (CDT) and 05:00Z (CST).
			// An entry ending at 04:30Z belongs to November (first midnight is 04:00Z).
			const entryEnd = DateTime.fromISO("2026-11-01T04:30:00Z").toSeconds();
			const entryId = await createEntry(havanaUser.id, {
				bucketId: havanaBucket,
				startTime: entryEnd - HOUR,
				endTime: entryEnd,
			});

			const octRange = await reportService.getMonthQueryRange(
				havanaUser.id,
				undefined,
				DateTime.fromISO("2026-10-15T12:00:00", { zone: "America/Havana" }).toSeconds(),
			);
			const novRange = await reportService.getMonthQueryRange(
				havanaUser.id,
				undefined,
				DateTime.fromISO("2026-11-15T12:00:00", { zone: "America/Havana" }).toSeconds(),
			);
			expect(octRange.EndTime).toBe(novRange.StartTime);

			const novTotals = await reportService.getBucketTotals(havanaUser.id, "2026-11-01", "2026-11-30");
			const octQuery = await entryService.searchEntries(havanaUser.id, {
				startTime: octRange.StartTime,
				endTime: octRange.EndTime,
				minDuration: 0,
				maxDuration: null,
				bucketIds: [],
				description: null,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			});
			const novQuery = await entryService.searchEntries(havanaUser.id, {
				startTime: novRange.StartTime,
				endTime: novRange.EndTime,
				minDuration: 0,
				maxDuration: null,
				bucketIds: [],
				description: null,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			});

			expect(octQuery.EntryCount).toBe(0);
			expect(novQuery.Query.map((entry) => entry.Id)).toEqual([entryId]);
			expect(novTotals[0]!.TotalDuration).toBe(HOUR);
			expect(novQuery.TotalDuration).toBe(novTotals[0]!.TotalDuration);
		});

		it("matches ReportService.getBucketTotals after a mid-month LA -> NY timezone change (both current and historical month lookup)", async () => {
			const travelUser = await createUser({ timezone: "America/Los_Angeles" });
			const travelBucket = await createBucket(travelUser.id);
			const oct1La = DateTime.fromISO("2026-10-01T00:00:00", { zone: "America/Los_Angeles" }).toSeconds();
			const nov15 = DateTime.fromISO("2026-11-15T12:00:00Z").toSeconds();
			await timezoneRepository.createTimezoneHistory({
				user_id: travelUser.id,
				timezone_id: await timezoneIdFor("America/Los_Angeles"),
				changed_at: oct1La,
				changed_by: "test",
			});
			await timezoneRepository.createTimezoneHistory({
				user_id: travelUser.id,
				timezone_id: await timezoneIdFor("America/New_York"),
				changed_at: nov15,
				changed_by: "test",
			});

			// 2026-11-01T05:00Z is Oct 31 22:00 in Los Angeles (October), even though it
			// would be Nov 1 01:00 in New York. 2026-11-01T08:00Z is Nov 1 01:00 in LA (November).
			const octInLa = DateTime.fromISO("2026-11-01T05:00:00Z").toSeconds();
			const novInLa = DateTime.fromISO("2026-11-01T08:00:00Z").toSeconds();
			await createEntry(travelUser.id, { bucketId: travelBucket, startTime: octInLa - HOUR, endTime: octInLa });
			const novEntryId = await createEntry(travelUser.id, { bucketId: travelBucket, startTime: novInLa - HOUR, endTime: novInLa });

			// Current-month lookup late in November (while in NY) and historical-month lookup from December agree.
			const novCurrent = await reportService.getMonthQueryRange(
				travelUser.id,
				undefined,
				DateTime.fromISO("2026-11-20T12:00:00", { zone: "America/New_York" }).toSeconds(),
			);
			const novHistorical = await reportService.getMonthQueryRange(travelUser.id, { year: 2026, month: 11 });
			expect(novHistorical).toEqual(novCurrent);

			const novTotals = await reportService.getBucketTotals(travelUser.id, "2026-11-01", "2026-11-30");
			const novQuery = await entryService.searchEntries(travelUser.id, {
				startTime: novHistorical.StartTime,
				endTime: novHistorical.EndTime,
				minDuration: 0,
				maxDuration: null,
				bucketIds: [],
				description: null,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			});

			expect(novQuery.Query.map((entry) => entry.Id)).toEqual([novEntryId]);
			expect(novQuery.TotalDuration).toBe(novTotals[0]!.TotalDuration);
		});
	});

	describe("description LIKE escaping (COR-9)", () => {
		it("COR-9: a description search for a percent sign matches the literal substring", async () => {
			const startTime = ny("2024-04-08T10:00");
			const endTime = startTime + HOUR;
			const matching = await createEntry(user.id, { bucketId, startTime, endTime, description: "Reached 100%" });
			await createEntry(user.id, { bucketId, startTime, endTime, description: "Read chapter" });

			const result = await entryService.searchEntries(user.id, {
				startTime: ny("2024-04-08T00:00"),
				endTime: ny("2024-04-09T00:00"),
				minDuration: 0,
				maxDuration: 23 * HOUR + 59 * 60 + 59,
				bucketIds: [],
				description: "%",
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			});

			expect(result.Query.map((entry) => entry.Id)).toEqual([matching]);
		});

		it("COR-9: a description search for an underscore or backslash matches literally", async () => {
			const startTime = ny("2024-04-08T10:00");
			const endTime = startTime + HOUR;
			const underscoreId = await createEntry(user.id, { bucketId, startTime, endTime, description: "task_one" });
			await createEntry(user.id, { bucketId, startTime, endTime, description: "taskXone" });
			const backslashId = await createEntry(user.id, { bucketId, startTime, endTime, description: "C:\\notes" });
			await createEntry(user.id, { bucketId, startTime, endTime, description: "C:notes" });

			const base: EntrySearchInput = {
				startTime: ny("2024-04-08T00:00"),
				endTime: ny("2024-04-09T00:00"),
				minDuration: 0,
				maxDuration: 23 * HOUR + 59 * 60 + 59,
				bucketIds: [],
				description: null,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			};

			const underResult = await entryService.searchEntries(user.id, { ...base, description: "task_one" });
			expect(underResult.Query.map((entry) => entry.Id)).toEqual([underscoreId]);

			const slashResult = await entryService.searchEntries(user.id, { ...base, description: "C:\\notes" });
			expect(slashResult.Query.map((entry) => entry.Id)).toEqual([backslashId]);
		});
	});

	describe("duplicate tagIds (API-9)", () => {
		it("API-9: duplicate tagIds still match entries under an all-tags rule", async () => {
			const tagId = await createTag(user.id);
			const startTime = ny("2024-04-08T10:00");
			const endTime = startTime + HOUR;
			const entryId = await createEntry(user.id, { bucketId, startTime, endTime });
			await tagRepository.createEntryTags(entryId, [tagId]);

			const result = await entryService.searchEntries(user.id, {
				startTime: ny("2024-04-08T00:00"),
				endTime: ny("2024-04-09T00:00"),
				minDuration: 0,
				maxDuration: 23 * HOUR + 59 * 60 + 59,
				bucketIds: [],
				description: null,
				tagIds: [tagId, tagId],
				matchRule: "bucket_and_all_tags",
			});

			expect(result.Query.map((entry) => entry.Id)).toEqual([entryId]);
		});
	});
});
