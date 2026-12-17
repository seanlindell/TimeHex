import { describe, it, expect, beforeEach, vi } from "vitest";
import { DateTime } from "luxon";
import { sql } from "drizzle-orm";
import { countRows } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createTag, createUser, type TestUser } from "../helpers/factories";
import type { SummaryEntriesInput } from "~~/app/utils/server/services/interfaces/IEntryService";

/**
 * Entries, over real SQL and real settings rows.
 *
 * Two things here need a database. Which day an entry counts towards depends on
 * the account's stored time zone, joined out of `settings` and applied as a pair
 * of exclusive bounds — a mocked settings repository can only ever confirm that
 * the service asked. And every write here is a multi-table transaction, so
 * "nothing was written" is a claim about a rollback that only PostgreSQL can
 * settle.
 */

const HOUR = 3600;

/**
 * The summary input for a whole day, exactly as `server/api/entry/summary.get.ts`
 * builds it: the endpoint reads `startTime` and `endTime` off the query string
 * and casts them to numbers, so asking for a date alone really does hand the
 * service `undefined` for both, and the service falls back to the day's own
 * boundaries.
 */
function wholeDayInput(date: string): SummaryEntriesInput {
	return { startTime: undefined, endTime: undefined, minimumDuration: 0, date } as unknown as SummaryEntriesInput;
}

/** Epoch seconds at a given wall-clock time on a given day, in a given zone. */
function epochAt(isoDate: string, zone: string, hour: number, minute = 0): number {
	return Math.floor(DateTime.fromISO(isoDate, { zone }).set({ hour, minute }).toSeconds());
}

/**
 * Lets two writes of one account overlap again. Every scoring write now waits
 * for the account's cache lock, so the interleaving these tests force cannot
 * happen through the services; the checks they cover stay as the guard for a
 * write that does not take that lock.
 */
function skipCacheLock(): void {
	vi.spyOn(resolve("dayRecordRepository"), "lockUserCache").mockResolvedValue();
}

describe("EntryService", () => {
	const entryService = resolve("entryService");
	const entryRepository = resolve("entryRepository");
	const tagRepository = resolve("tagRepository");
	const transactionManager = resolve("transactionManager");

	let user: TestUser;
	let bucketId: number;

	beforeEach(async () => {
		user = await createUser({ timezone: "America/New_York" });
		bucketId = await createBucket(user.id, { code: "DW" });
	});

	describe("createEntry", () => {
		it("stores the entry with its tags", async () => {
			const tagId = await createTag(user.id);

			const entryId = await entryService.createEntry(user.id, {
				timeBucketId: bucketId,
				startTime: 1_700_000_000,
				endTime: 1_700_003_600,
				description: "reading",
				newTags: [tagId],
			});

			expect(entryId).not.toBeNull();

			const stored = await entryService.getEntryById(entryId!, user.id);

			expect(stored?.StartTime).toBe(1_700_000_000);
			expect(stored?.EndTime).toBe(1_700_003_600);
			expect(stored?.Description).toBe("reading");
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${entryId}`)).toBe(1);
		});

		it("refuses an entry that ends before it starts, and writes nothing", async () => {
			const entryId = await entryService.createEntry(user.id, {
				timeBucketId: bucketId,
				startTime: 1_700_003_600,
				endTime: 1_700_000_000,
				newTags: [],
			});

			expect(entryId).toBeNull();
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE user_id = ${user.id}`)).toBe(0);
		});

		it("refuses a zero-length entry", async () => {
			// The guard is `start < end`, so an entry that starts and ends at the
			// same instant is out too.
			const entryId = await entryService.createEntry(user.id, {
				timeBucketId: bucketId,
				startTime: 1_700_000_000,
				endTime: 1_700_000_000,
				newTags: [],
			});

			expect(entryId).toBeNull();
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE user_id = ${user.id}`)).toBe(0);
		});

		it("refuses a bucket belonging to another account", async () => {
			const stranger = await createUser();
			const theirBucket = await createBucket(stranger.id);

			const entryId = await entryService.createEntry(user.id, {
				timeBucketId: theirBucket,
				startTime: 1_700_000_000,
				endTime: 1_700_003_600,
				newTags: [],
			});

			expect(entryId).toBeNull();
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE user_id = ${user.id}`)).toBe(0);
		});

		it("refuses a tag belonging to another account, without writing the entry first", async () => {
			const stranger = await createUser();
			const theirTag = await createTag(stranger.id);

			const entryId = await entryService.createEntry(user.id, {
				timeBucketId: bucketId,
				startTime: 1_700_000_000,
				endTime: 1_700_003_600,
				newTags: [theirTag],
			});

			expect(entryId).toBeNull();
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE user_id = ${user.id}`)).toBe(0);
		});
	});

	describe("day boundaries", () => {
		/**
		 * The account's zone comes out of `settings`, so which entries belong to
		 * a day is a question about a joined row rather than about the server's
		 * own clock.
		 */

		it("reads the same timestamps into different days for accounts in different zones", async () => {
			// 03:00 UTC on 2025-03-10 is 23:00 on the 9th in New York and midday
			// on the 10th in Tokyo, so exactly one of these accounts should see
			// this entry on the 10th.
			const newYorker = await createUser({ timezone: "America/New_York" });
			const tokyoite = await createUser({ timezone: "Asia/Tokyo" });
			const newYorkBucket = await createBucket(newYorker.id);
			const tokyoBucket = await createBucket(tokyoite.id);

			const endTime = Math.floor(DateTime.fromISO("2025-03-10T03:00:00Z").toSeconds());
			await createEntry(newYorker.id, { bucketId: newYorkBucket, startTime: endTime - HOUR, endTime });
			await createEntry(tokyoite.id, { bucketId: tokyoBucket, startTime: endTime - HOUR, endTime });

			const newYorkDay = await entryService.getSummaryEntries(newYorker.id, wholeDayInput("2025-03-10"));
			const tokyoDay = await entryService.getSummaryEntries(tokyoite.id, wholeDayInput("2025-03-10"));

			expect(newYorkDay).toHaveLength(0);
			expect(tokyoDay).toHaveLength(1);
		});

		it("lists by end time, and with overlapping also what runs on past midnight", async () => {
			const zone = "America/New_York";
			const user = await createUser({ timezone: zone });
			const bucket = await createBucket(user.id);
			const at = (date: string, hour: number, minute = 0) => epochAt(date, zone, hour, minute);

			const intoTheDay = await createEntry(user.id, { bucketId: bucket, startTime: at("2025-03-11", 23, 30), endTime: at("2025-03-12", 0, 30) });
			const evening = await createEntry(user.id, { bucketId: bucket, startTime: at("2025-03-12", 22), endTime: at("2025-03-12", 23) });
			const pastMidnight = await createEntry(user.id, { bucketId: bucket, startTime: at("2025-03-12", 23), endTime: at("2025-03-13", 1) });
			// Ends exactly at the day's first instant: the previous day's either way.
			const endsAtMidnight = await createEntry(user.id, { bucketId: bucket, startTime: at("2025-03-11", 22), endTime: at("2025-03-12", 0) });

			const listed = await entryService.getSummaryEntries(user.id, wholeDayInput("2025-03-12"));
			const overlapping = await entryService.getSummaryEntries(user.id, { ...wholeDayInput("2025-03-12"), overlapping: true });

			expect(listed.map((entry) => entry.Id).sort()).toEqual([intoTheDay, evening].sort());
			expect(overlapping.map((entry) => entry.Id).sort()).toEqual([intoTheDay, evening, pastMidnight].sort());
			expect(overlapping.map((entry) => entry.Id)).not.toContain(endsAtMidnight);
		});

		it("finds no overlap in an empty or reversed range, even with an entry spanning it", async () => {
			const zone = "America/New_York";
			const user = await createUser({ timezone: zone });
			const bucket = await createBucket(user.id);
			const noon = epochAt("2025-03-12", zone, 12);
			await createEntry(user.id, { bucketId: bucket, startTime: noon - HOUR, endTime: noon + HOUR });

			const range = (startTime: number, endTime: number) =>
				({ startTime, endTime, minimumDuration: 0, date: undefined, overlapping: true }) as unknown as SummaryEntriesInput;

			expect(await entryService.getSummaryEntries(user.id, range(noon, noon))).toEqual([]);
			expect(await entryService.getSummaryEntries(user.id, range(noon + 60, noon - 60))).toEqual([]);
			expect(await entryService.getSummaryEntries(user.id, range(noon - 60, noon + 60))).toHaveLength(1);
		});

		it("keeps a day 23 hours long when the clocks go forward", async () => {
			// 2025-03-09 in New York starts at 05:00 UTC and ends at 04:00 UTC on
			// the 10th: the day loses an hour. An entry finishing at 04:30 UTC is
			// past the end of it and belongs to the 10th.
			const springForward = await createUser({ timezone: "America/New_York" });
			const springBucket = await createBucket(springForward.id);

			const insideId = await createEntry(springForward.id, {
				bucketId: springBucket,
				startTime: Math.floor(DateTime.fromISO("2025-03-09T18:00:00Z").toSeconds()) - HOUR,
				endTime: Math.floor(DateTime.fromISO("2025-03-09T18:00:00Z").toSeconds()),
			});
			const afterId = await createEntry(springForward.id, {
				bucketId: springBucket,
				startTime: Math.floor(DateTime.fromISO("2025-03-10T04:30:00Z").toSeconds()) - HOUR,
				endTime: Math.floor(DateTime.fromISO("2025-03-10T04:30:00Z").toSeconds()),
			});

			const day = await entryService.getSummaryEntries(springForward.id, wholeDayInput("2025-03-09"));

			expect(day.map((entry) => entry.Id)).toContain(insideId);
			expect(day.map((entry) => entry.Id)).not.toContain(afterId);
		});

		it("lists today by end time, leaving out what ended yesterday or ends tomorrow", async () => {
			const zone = "America/New_York";
			const today = DateTime.now().setZone(zone).toISODate()!;
			const yesterday = DateTime.now().setZone(zone).minus({ days: 1 }).toISODate()!;
			const tomorrow = DateTime.now().setZone(zone).plus({ days: 1 }).toISODate()!;

			const endedTodayId = await createEntry(user.id, {
				bucketId,
				startTime: epochAt(today, zone, 1),
				endTime: epochAt(today, zone, 2),
			});
			const endedYesterdayId = await createEntry(user.id, {
				bucketId,
				startTime: epochAt(yesterday, zone, 22),
				endTime: epochAt(yesterday, zone, 23),
			});
			// A manually created entry in the future. The window is bounded at
			// both ends precisely so this does not sit in "today" forever.
			const endsTomorrowId = await createEntry(user.id, {
				bucketId,
				startTime: epochAt(tomorrow, zone, 1),
				endTime: epochAt(tomorrow, zone, 2),
			});

			const ids = (await entryService.getTodayEntries(user.id)).map((entry) => entry.Id);

			expect(ids).toContain(endedTodayId);
			expect(ids).not.toContain(endedYesterdayId);
			expect(ids).not.toContain(endsTomorrowId);
		});

		it("lists today by start time when the account is set to start_time", async () => {
			const zone = "America/New_York";
			const startTimeUser = await createUser({ timezone: zone, entryFillType: "start_time" });
			const startTimeBucket = await createBucket(startTimeUser.id);
			const today = DateTime.now().setZone(zone).toISODate()!;
			const yesterday = DateTime.now().setZone(zone).minus({ days: 1 }).toISODate()!;

			const startedTodayId = await createEntry(startTimeUser.id, {
				bucketId: startTimeBucket,
				startTime: epochAt(today, zone, 2),
				endTime: epochAt(today, zone, 3),
			});
			// Ran through midnight. On `end_time` this belongs to today; on
			// `start_time` it belongs to yesterday.
			const startedYesterdayId = await createEntry(startTimeUser.id, {
				bucketId: startTimeBucket,
				startTime: epochAt(yesterday, zone, 23),
				endTime: epochAt(today, zone, 1),
			});

			const ids = (await entryService.getTodayEntries(startTimeUser.id)).map((entry) => entry.Id);

			expect(ids).toContain(startedTodayId);
			expect(ids).not.toContain(startedYesterdayId);
		});

		it("clamps entries to the day's edges when the account is set to split_time", async () => {
			const zone = "America/New_York";
			const splitUser = await createUser({ timezone: zone, entryFillType: "split_time" });
			const splitBucket = await createBucket(splitUser.id);
			const today = DateTime.now().setZone(zone).toISODate()!;
			const yesterday = DateTime.now().setZone(zone).minus({ days: 1 }).toISODate()!;
			const tomorrow = DateTime.now().setZone(zone).plus({ days: 1 }).toISODate()!;

			const dayStart = Math.floor(DateTime.fromISO(today, { zone }).startOf("day").toSeconds());
			// Midnight, not 23:59:59: an entry still running at the end of the day
			// covers the day right up to its edge, and clamping to `endOf("day")`
			// quietly shaved the last second off it.
			const nextDayStart = Math.floor(DateTime.fromISO(today, { zone }).startOf("day").plus({ days: 1 }).toSeconds());

			const acrossStartId = await createEntry(splitUser.id, {
				bucketId: splitBucket,
				startTime: epochAt(yesterday, zone, 23),
				endTime: epochAt(today, zone, 1),
			});
			const acrossEndId = await createEntry(splitUser.id, {
				bucketId: splitBucket,
				startTime: epochAt(today, zone, 23),
				endTime: epochAt(tomorrow, zone, 1),
			});

			const entries = await entryService.getTodayEntries(splitUser.id);
			const byId = new Map(entries.map((entry) => [entry.Id, entry]));

			// Both are reported as the part of them that falls inside today,
			// beside the stored times an edit sends back.
			expect(byId.get(acrossStartId)?.OwnedStartTime).toBe(dayStart);
			expect(byId.get(acrossStartId)?.StartTime).toBe(epochAt(yesterday, zone, 23));
			expect(byId.get(acrossEndId)?.OwnedEndTime).toBe(nextDayStart);
			expect(byId.get(acrossEndId)?.EndTime).toBe(epochAt(tomorrow, zone, 1));
		});
	});

	describe("searchEntries", () => {
		it("requires every tag under an `all tags` rule and any one under `any tags`", async () => {
			// The tag side of this query is a correlated COUNT(DISTINCT ...)
			// subquery compared against the number of tags asked for, which is
			// the sort of thing that either works in PostgreSQL or does not.
			const searcher = await createUser();
			const searchBucket = await createBucket(searcher.id);
			const first = await createTag(searcher.id);
			const second = await createTag(searcher.id);

			const bothId = await createEntry(searcher.id, {
				bucketId: searchBucket,
				startTime: 1_700_000_000,
				endTime: 1_700_003_600,
			});
			const oneId = await createEntry(searcher.id, {
				bucketId: searchBucket,
				startTime: 1_700_007_200,
				endTime: 1_700_010_800,
			});

			await tagRepository.createEntryTags(bothId, [first, second]);
			await tagRepository.createEntryTags(oneId, [first]);

			const filters = {
				startTime: 1_699_000_000,
				endTime: 1_701_000_000,
				minDuration: 0,
				maxDuration: 999_999,
				bucketIds: [],
				description: null,
				tagIds: [first, second],
			};

			const all = await entryService.searchEntries(searcher.id, { ...filters, matchRule: "bucket_and_all_tags" });
			const any = await entryService.searchEntries(searcher.id, { ...filters, matchRule: "bucket_and_any_tags" });

			expect(all.Query.map((entry) => entry.Id)).toEqual([bothId]);
			expect(any.Query.map((entry) => entry.Id).sort()).toEqual([bothId, oneId].sort());
			expect(any.TotalDuration).toBe(2 * HOUR);
		});

		it("matches descriptions case-insensitively", async () => {
			const searcher = await createUser();
			const searchBucket = await createBucket(searcher.id);
			const matchId = await createEntry(searcher.id, {
				bucketId: searchBucket,
				startTime: 1_700_000_000,
				endTime: 1_700_003_600,
				description: "Deep Work Session",
			});
			await createEntry(searcher.id, {
				bucketId: searchBucket,
				startTime: 1_700_007_200,
				endTime: 1_700_010_800,
				description: "email",
			});

			const found = await entryService.searchEntries(searcher.id, {
				startTime: 1_699_000_000,
				endTime: 1_701_000_000,
				minDuration: 0,
				maxDuration: 999_999,
				bucketIds: [],
				description: "deep work",
				tagIds: [],
				matchRule: "bucket_and_all_tags",
			});

			expect(found.Query.map((entry) => entry.Id)).toEqual([matchId]);
			expect(found.EntryCount).toBe(1);
		});
	});

	describe("editEntry", () => {
		// A timer is banked whole however long it ran, so an entry can be longer
		// than the 31-day cap; an edit may move or shorten it, never lengthen it.
		// That allowance comes from the entry as read, so two edits racing must
		// not let the second lengthen what the first shortened.
		it("refuses an over-cap edit once a concurrent edit has shortened the entry", async () => {
			const day = 24 * 3600;
			const now = Math.floor(Date.now() / 1000);
			const start = now - 61 * day;
			const entryId = await createEntry(user.id, { bucketId, startTime: start, endTime: now - day });

			// Pause the first edit (to 50 days) right after it has read the entry.
			let markRead!: () => void;
			let release!: () => void;
			const read = { promise: new Promise<void>((done) => (markRead = done)), resolve: () => markRead() };
			const proceed = { promise: new Promise<void>((done) => (release = done)), resolve: () => release() };
			const getEntry = entryRepository.getEntryByIdUnscoped.bind(entryRepository);
			vi.spyOn(entryRepository, "getEntryByIdUnscoped").mockImplementationOnce(async (id) => {
				const row = await getEntry(id);
				read.resolve();
				await proceed.promise;
				return row;
			});

			skipCacheLock();
			try {
				const lengthening = entryService.editEntry(user.id, { id: entryId, startTime: start + 10 * day, newTags: [] });
				await read.promise;
				// The second edit shortens it to 40 days and commits first.
				expect(await entryService.editEntry(user.id, { id: entryId, startTime: start + 20 * day, newTags: [] })).toMatchObject({ success: true });
				proceed.resolve();

				expect(await lengthening).toMatchObject({ success: false });
			} finally {
				proceed.resolve();
				vi.restoreAllMocks();
			}

			expect((await entryRepository.getEntryById(entryId, user.id))?.start_time).toBe(start + 20 * day);
		});

		it("does not let a description edit put back times a concurrent edit corrected", async () => {
			const day = 24 * 3600;
			const now = Math.floor(Date.now() / 1000);
			const start = now - 61 * day;
			const entryId = await createEntry(user.id, { bucketId, startTime: start, endTime: now - day });

			let markRead!: () => void;
			let release!: () => void;
			const read = new Promise<void>((done) => (markRead = done));
			const proceed = new Promise<void>((done) => (release = done));
			const getEntry = entryRepository.getEntryByIdUnscoped.bind(entryRepository);
			vi.spyOn(entryRepository, "getEntryByIdUnscoped").mockImplementationOnce(async (id) => {
				const row = await getEntry(id);
				markRead();
				await proceed;
				return row;
			});

			skipCacheLock();
			try {
				// A rename reads the 60-day entry...
				const renaming = entryService.editEntry(user.id, { id: entryId, description: "renamed", newTags: [] });
				await read;
				// ...while another edit shortens it to an hour, and commits.
				expect(await entryService.editEntry(user.id, { id: entryId, startTime: now - day - 3600, newTags: [] })).toMatchObject({ success: true });
				release();

				expect(await renaming).toMatchObject({ success: true });
			} finally {
				release();
				vi.restoreAllMocks();
			}

			const stored = await entryRepository.getEntryById(entryId, user.id);
			expect(stored?.description).toBe("renamed");
			expect(stored?.start_time).toBe(now - day - 3600);
		});

		it("hands back the times the row holds after an update that leaves them out", async () => {
			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });

			const stored = await entryRepository.updateEntry(entryId, { description: "renamed", time_bucket_id: bucketId });

			// What the post-commit refresh uses, even when this edit never read them.
			expect(stored).toEqual({ start_time: 1_700_000_000, end_time: 1_700_003_600 });
		});

		// Two moves of the same entry: the one that read the old times must not
		// overwrite the other, or the days it refreshes would miss the
		// interval it replaced, which keeps counting an entry no longer there.
		it("refuses a move that read times another move has replaced", async () => {
			const day = 24 * 3600;
			const now = Math.floor(Date.now() / 1000);
			const entryId = await createEntry(user.id, { bucketId, startTime: now - 3 * day, endTime: now - 3 * day + 3600 });

			let markRead!: () => void;
			let release!: () => void;
			const read = new Promise<void>((done) => (markRead = done));
			const proceed = new Promise<void>((done) => (release = done));
			const getEntry = entryRepository.getEntryByIdUnscoped.bind(entryRepository);
			vi.spyOn(entryRepository, "getEntryByIdUnscoped").mockImplementationOnce(async (id) => {
				const row = await getEntry(id);
				markRead();
				await proceed;
				return row;
			});

			skipCacheLock();
			try {
				const toDayC = entryService.editEntry(user.id, { id: entryId, startTime: now - day, endTime: now - day + 3600, newTags: [] });
				await read;
				expect(await entryService.editEntry(user.id, { id: entryId, startTime: now - 2 * day, endTime: now - 2 * day + 3600, newTags: [] })).toMatchObject({ success: true });
				release();

				expect(await toDayC).toMatchObject({ success: false });
			} finally {
				release();
				vi.restoreAllMocks();
			}

			expect((await entryRepository.getEntryById(entryId, user.id))?.start_time).toBe(now - 2 * day);
		});

		// #292 (USE2-6): the phone moves the entry to another bucket and tag
		// while the desktop form is open; the desktop then saves a new
		// description, sending only that field and the value it read.
		it("keeps another device's bucket and tags under a description-only edit, and refuses one of the same field", async () => {
			const otherBucket = await createBucket(user.id);
			const focus = await createTag(user.id);
			const mobile = await createTag(user.id);
			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });
			await tagRepository.createEntryTags(entryId, [focus]);

			// The phone, which sends no expected values.
			expect(await entryService.editEntry(user.id, {
				id: entryId, timeBucketId: otherBucket, description: "Phone edit", newTags: [mobile],
			})).toEqual({ success: true });

			// The desktop read "" as the description: refused, nothing written.
			expect(await entryService.editEntry(user.id, {
				id: entryId, description: "Desktop note", expected: { description: "" },
			})).toEqual({ success: false, reason: "conflict" });

			// Told so, it reloads and edits again.
			expect(await entryService.editEntry(user.id, {
				id: entryId, description: "Desktop note", expected: { description: "Phone edit" },
			})).toEqual({ success: true });

			const stored = await entryService.getEntryViewModelById(entryId, user.id);
			expect(stored!.Description).toBe("Desktop note");
			expect(stored!.TimeBucketId).toBe(otherBucket);
			expect(stored!.TagIds).toEqual([mobile]);
		});

		it("refuses an interval that a create would have refused, and writes nothing", async () => {
			// `createEntry` requires `start < end`; an edit has to hold to the
			// same rule, or the impossible interval gets in through the side
			// door and every duration derived from it comes out negative.
			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });

			expect(
				await entryService.editEntry(user.id, {
					id: entryId,
					startTime: 1_700_003_600,
					endTime: 1_700_000_000,
					newTags: [],
				}),
			).toMatchObject({ success: false });

			const stored = await entryService.getEntryById(entryId, user.id);

			expect(stored!.StartTime).toBe(1_700_000_000);
			expect(stored!.EndTime).toBe(1_700_003_600);
		});

		it("judges a one-sided edit against the stored value on the other side", async () => {
			// Only `startTime` is supplied, so the interval that would be stored
			// is the new start against the entry's own end — which it overruns.
			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });

			expect(
				await entryService.editEntry(user.id, { id: entryId, startTime: 1_700_007_200, newTags: [] }),
			).toMatchObject({ success: false });

			const stored = await entryService.getEntryById(entryId, user.id);

			expect(stored!.StartTime).toBe(1_700_000_000);
		});

		it("leaves the tags alone when the interval is refused", async () => {
			// The guard runs before the transaction, so the tag rows the edit
			// would have replaced are still the original ones.
			const tagId = await createTag(user.id);
			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });
			await tagRepository.createEntryTags(entryId, [tagId]);

			expect(
				await entryService.editEntry(user.id, {
					id: entryId,
					startTime: 1_700_003_600,
					endTime: 1_700_000_000,
					newTags: [],
				}),
			).toMatchObject({ success: false });

			expect(await countRows(sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${entryId}`)).toBe(1);
		});
	});

	describe("splitEntry", () => {
		it("replaces the entry with two that meet at the split point, and copies its tags to both", async () => {
			const tagId = await createTag(user.id);
			const originalId = await createEntry(user.id, {
				bucketId,
				startTime: 1_700_000_000,
				endTime: 1_700_007_200,
				description: "long",
			});
			await tagRepository.createEntryTags(originalId, [tagId]);

			expect(await entryService.splitEntry(user.id, { id: originalId, splitTimestamp: 1_700_003_600 })).toBe(true);

			expect(await entryRepository.getEntryByIdUnscoped(originalId)).toBeNull();
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${originalId}`)).toBe(0);

			const halves = await entryRepository.getEntriesWithBucketOverlappingRange(user.id, 1_699_000_000, 1_701_000_000);

			expect(halves).toHaveLength(2);
			expect(halves[0]!.start_time).toBe(1_700_000_000);
			expect(halves[0]!.end_time).toBe(1_700_003_600);
			expect(halves[1]!.start_time).toBe(1_700_003_600);
			expect(halves[1]!.end_time).toBe(1_700_007_200);

			for (const half of halves) {
				expect(await countRows(sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${half.id}`)).toBe(1);
			}
		});

		it("refuses to split another account's entry", async () => {
			const stranger = await createUser();
			const theirBucket = await createBucket(stranger.id);
			const theirEntry = await createEntry(stranger.id, {
				bucketId: theirBucket,
				startTime: 1_700_000_000,
				endTime: 1_700_007_200,
			});

			expect(await entryService.splitEntry(user.id, { id: theirEntry, splitTimestamp: 1_700_003_600 })).toBe(false);
			expect(await entryRepository.getEntryByIdUnscoped(theirEntry)).not.toBeNull();
		});

		it("refuses a split point outside the entry, and writes nothing", async () => {
			// Nothing downstream would notice: a split before the start yields
			// one entry running backwards and another longer than the original.
			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });

			expect(await entryService.splitEntry(user.id, { id: entryId, splitTimestamp: 1_699_000_000 })).toBe(false);
			expect(await entryService.splitEntry(user.id, { id: entryId, splitTimestamp: 1_700_007_200 })).toBe(false);

			expect(await entryRepository.getEntryByIdUnscoped(entryId)).not.toBeNull();
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE user_id = ${user.id}`)).toBe(1);
		});

		it("refuses a split point on either edge of the entry", async () => {
			// Splitting on an edge leaves one half zero-length, which is what
			// `createEntry` refuses too.
			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });

			expect(await entryService.splitEntry(user.id, { id: entryId, splitTimestamp: 1_700_000_000 })).toBe(false);
			expect(await entryService.splitEntry(user.id, { id: entryId, splitTimestamp: 1_700_003_600 })).toBe(false);

			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE user_id = ${user.id}`)).toBe(1);
		});
	});

	describe("deleteEntryById", () => {
		it("takes the entry's tags with it", async () => {
			const tagId = await createTag(user.id);
			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });
			await tagRepository.createEntryTags(entryId, [tagId]);

			expect(await entryService.deleteEntryById(entryId, user.id)).toBe(true);

			expect(await entryRepository.getEntryByIdUnscoped(entryId)).toBeNull();
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${entryId}`)).toBe(0);
			// The tag itself survives; only the link to this entry went.
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM tags WHERE id = ${tagId}`)).toBe(1);
		});

		it("leaves another account's entry alone", async () => {
			const stranger = await createUser();
			const theirBucket = await createBucket(stranger.id);
			const theirEntry = await createEntry(stranger.id, {
				bucketId: theirBucket,
				startTime: 1_700_000_000,
				endTime: 1_700_003_600,
			});

			expect(await entryService.deleteEntryById(theirEntry, user.id)).toBe(false);
			expect(await entryRepository.getEntryByIdUnscoped(theirEntry)).not.toBeNull();
		});
	});

	describe("transactions", () => {
		it("rolls the entry back when linking its tags fails", async () => {
			// The write half of `createEntry`, with a tag id the foreign key will
			// refuse. Repositories take no transaction argument — they pick the
			// open one up out of async storage — so this is also the check that
			// the ambient transaction really reaches them.
			await expect(
				transactionManager.run(async () => {
					const entryId = await entryRepository.createEntry({
						user_id: user.id,
						time_bucket_id: bucketId,
						description: "doomed",
						start_time: 1_700_000_000,
						end_time: 1_700_003_600,
					});

					await tagRepository.createEntryTags(entryId, [2_000_000_000]);
				}),
			).rejects.toThrow();

			expect(
				await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE user_id = ${user.id} AND description = 'doomed'`),
			).toBe(0);
		});
	});
});
