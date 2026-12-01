import { describe, it, expect, beforeEach } from "vitest";
import { DateTime } from "luxon";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createTag, createUser, type TestUser } from "../helpers/factories";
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
	const bucketService = resolve("bucketService");
	const reportService = resolve("reportService");
	const tagRepository = resolve("tagRepository");

	let user: TestUser;
	let bucketId: number;

	beforeEach(async () => {
		user = await createUser({ timezone: ZONE });
		bucketId = await createBucket(user.id);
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

		it("GOAL-4: the default query totals the same time as the month's bucket totals when an entry runs past a day", async () => {
			const nov2026 = DateTime.fromISO("2026-11-15T12:00:00", { zone: ZONE });
			await createEntry(user.id, { bucketId, startTime: ny("2026-11-10T09:00"), endTime: ny("2026-11-11T10:00") });
			await createEntry(user.id, { bucketId, startTime: ny("2026-11-12T09:00"), endTime: ny("2026-11-12T10:00") });

			const totals = await bucketService.getBucketTotals(user.id, ny("2026-11-01T00:00"), ny("2026-12-01T00:00"));
			const query = await entryService.searchEntries(user.id, pageDefaultsFor(nov2026));

			expect(totals[0]!.TotalDuration).toBe(26 * HOUR);
			expect(query.TotalDuration).toBe(totals[0]!.TotalDuration);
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
