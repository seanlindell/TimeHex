import { describe, it, expect, beforeAll } from "vitest";
import { EntryRepository } from "~~/app/utils/server/repositories/EntryRepository";
import { createBucket, createEntry, createUser, type TestUser } from "../helpers/factories";

/**
 * The entry queries against real SQL.
 *
 * Two things here are invisible to a mocked repository test. The first is where
 * a range actually stops: only PostgreSQL can settle which rows a given pair of
 * bounds returns, and the whole point of the convention in `EntryRepository` is
 * that consecutive days tile — an entry landing exactly on a boundary is owned
 * by one day, never by both and never by neither. The second is what the driver
 * hands back: `bigint` columns arrive as strings, so an aggregate over one is a
 * string too unless something converts it.
 */

// One hour, somewhere in the middle of an arbitrary day, as epoch seconds.
const HOUR = 3600;
const DAY_START = 1_700_000_000;
const DAY_END = DAY_START + 24 * HOUR;

describe("EntryRepository", () => {
	const repository = new EntryRepository();

	let user: TestUser;
	let otherUser: TestUser;
	let bucketId: number;
	let otherBucketId: number;

	beforeAll(async () => {
		user = await createUser();
		otherUser = await createUser();
		bucketId = await createBucket(user.id, { name: "Focus", code: "FOC" });
		otherBucketId = await createBucket(otherUser.id);
	});

	describe("getEntriesWithBucketByEndTimeRange", () => {
		it("owns an entry ending exactly on the upper bound, and leaves the lower one to the day before", async () => {
			// `(rangeStart, rangeEnd]`: an entry is owned by the day it finished
			// in, so one ending at the stroke of midnight belongs to the day that
			// just closed and not to the one opening. That is what makes two
			// adjacent days tile the timeline instead of dropping the entry
			// between them, as `>`/`<` on both sides used to.
			const onStart = await createEntry(user.id, { bucketId, startTime: DAY_START - HOUR, endTime: DAY_START });
			const onEnd = await createEntry(user.id, { bucketId, startTime: DAY_END - HOUR, endTime: DAY_END });
			const inside = await createEntry(user.id, { bucketId, startTime: DAY_START + HOUR, endTime: DAY_START + 2 * HOUR });

			const found = await repository.getEntriesWithBucketByEndTimeRange(user.id, DAY_START, DAY_END, 0);
			const ids = found.map((entry) => entry.id);

			expect(ids).toContain(inside);
			expect(ids).toContain(onEnd);
			expect(ids).not.toContain(onStart);

			// ...and the following day does not claim it a second time.
			const nextDay = await repository.getEntriesWithBucketByEndTimeRange(user.id, DAY_END, DAY_END + 24 * HOUR, 0);
			expect(nextDay.map((entry) => entry.id)).not.toContain(onEnd);
		});

		// The reported defect: the upper bound used to be the floored
		// `endOf("day")`, 23:59:59, compared with a strict `<` — so an entry
		// ending at exactly 23:59:59 was missing from its own day's summary.
		it("keeps an entry ending at the last second before midnight", async () => {
			const lastSecond = await createEntry(user.id, {
				bucketId,
				startTime: DAY_END - HOUR,
				endTime: DAY_END - 1,
			});

			const found = await repository.getEntriesWithBucketByEndTimeRange(user.id, DAY_START, DAY_END, 0);

			expect(found.map((entry) => entry.id)).toContain(lastSecond);
		});

		it("filters on duration strictly, so an entry exactly as long as the minimum is dropped", async () => {
			const exactly = await createEntry(user.id, {
				bucketId,
				startTime: DAY_START + 3 * HOUR,
				endTime: DAY_START + 4 * HOUR,
			});
			const longer = await createEntry(user.id, {
				bucketId,
				startTime: DAY_START + 5 * HOUR,
				endTime: DAY_START + 6 * HOUR + 1,
			});

			const found = await repository.getEntriesWithBucketByEndTimeRange(user.id, DAY_START, DAY_END, HOUR);
			const ids = found.map((entry) => entry.id);

			expect(ids).not.toContain(exactly);
			expect(ids).toContain(longer);
		});

		it("returns entries in start order, with their bucket joined on", async () => {
			const later = await createEntry(user.id, {
				bucketId,
				startTime: DAY_START + 20 * HOUR,
				endTime: DAY_START + 21 * HOUR,
			});
			const earlier = await createEntry(user.id, {
				bucketId,
				startTime: DAY_START + 10 * HOUR,
				endTime: DAY_START + 11 * HOUR,
			});

			const found = await repository.getEntriesWithBucketByEndTimeRange(user.id, DAY_START, DAY_END, 0);
			const positions = [found.findIndex((entry) => entry.id === earlier), found.findIndex((entry) => entry.id === later)];

			expect(positions[0]).toBeGreaterThanOrEqual(0);
			expect(positions[0]).toBeLessThan(positions[1]!);
			expect(found.find((entry) => entry.id === earlier)?.time_bucket_code).toBe("FOC");
		});

		it("never returns another account's entries", async () => {
			const theirs = await createEntry(otherUser.id, {
				bucketId: otherBucketId,
				startTime: DAY_START + HOUR,
				endTime: DAY_START + 2 * HOUR,
			});

			const found = await repository.getEntriesWithBucketByEndTimeRange(user.id, DAY_START, DAY_END, 0);

			expect(found.map((entry) => entry.id)).not.toContain(theirs);
		});
	});

	describe("getEntriesWithBucketStartingBetween", () => {
		// `[rangeStart, rangeEnd)`: midnight opens a day, so an entry starting on
		// the stroke of it is that day's. The lower bound used to be a strict `>`,
		// which left it out of both days.
		it("owns an entry starting exactly on the lower bound, and leaves the upper one to the next day", async () => {
			const onStart = await createEntry(user.id, { bucketId, startTime: DAY_START, endTime: DAY_START + HOUR });
			const onEnd = await createEntry(user.id, { bucketId, startTime: DAY_END, endTime: DAY_END + HOUR });

			const found = await repository.getEntriesWithBucketStartingBetween(user.id, DAY_START, DAY_END);
			const ids = found.map((entry) => entry.id);

			expect(ids).toContain(onStart);
			expect(ids).not.toContain(onEnd);

			const nextDay = await repository.getEntriesWithBucketStartingBetween(user.id, DAY_END, DAY_END + 24 * HOUR);
			expect(nextDay.map((entry) => entry.id)).toContain(onEnd);
		});
	});

	describe("getEntriesWithBucketOverlappingRange", () => {
		it("includes an entry that starts before the range and ends after it", async () => {
			// This is what `split_time` accounting needs: an entry running from
			// yesterday evening into tomorrow morning still has time inside
			// today, so today has to see it even though neither of its ends is
			// in range.
			const spanning = await createEntry(user.id, {
				bucketId,
				startTime: DAY_START - 5 * HOUR,
				endTime: DAY_END + 5 * HOUR,
			});

			const overlapping = await repository.getEntriesWithBucketOverlappingRange(user.id, DAY_START, DAY_END);
			const endingInside = await repository.getEntriesWithBucketEndingBetween(user.id, DAY_START, DAY_END);

			expect(overlapping.map((entry) => entry.id)).toContain(spanning);
			expect(endingInside.map((entry) => entry.id)).not.toContain(spanning);
		});
	});

	describe("bigint columns", () => {
		it("returns the earliest end time as a number, not the string the driver produces", async () => {
			const scoped = await createUser();
			const scopedBucket = await createBucket(scoped.id);
			await createEntry(scoped.id, { bucketId: scopedBucket, startTime: DAY_START, endTime: DAY_START + HOUR });
			await createEntry(scoped.id, { bucketId: scopedBucket, startTime: DAY_START + HOUR, endTime: DAY_START + 2 * HOUR });

			const first = await repository.getFirstEntryEndTime(scoped.id);

			// `MIN()` over a bigint arrives as "1700003600". Callers compare it
			// to an epoch number and bucket it into a day, so the coercion in the
			// repository is load-bearing.
			expect(typeof first).toBe("number");
			expect(first).toBe(DAY_START + HOUR);
		});

		it("has no earliest end time for an account with no entries", async () => {
			const empty = await createUser();

			expect(await repository.getFirstEntryEndTime(empty.id)).toBeNull();
		});

		it("counts a bucket's entries as a number", async () => {
			const counted = await createUser();
			const countedBucket = await createBucket(counted.id);
			const otherCountedBucket = await createBucket(counted.id);
			await createEntry(counted.id, { bucketId: countedBucket, startTime: DAY_START, endTime: DAY_START + HOUR });
			await createEntry(counted.id, { bucketId: countedBucket, startTime: DAY_END, endTime: DAY_END + HOUR });
			await createEntry(counted.id, { bucketId: otherCountedBucket, startTime: DAY_START, endTime: DAY_START + HOUR });

			const count = await repository.countEntriesByBucketId(countedBucket, counted.id);

			expect(count).toBe(2);
			expect(typeof count).toBe("number");
		});
	});

	describe("getBucketTotalsByEndTimeRange", () => {
		it("sums each bucket's time inside the window", async () => {
			const summed = await createUser();
			const first = await createBucket(summed.id, { code: "AAA" });
			const second = await createBucket(summed.id, { code: "BBB" });

			await createEntry(summed.id, { bucketId: first, startTime: DAY_START + HOUR, endTime: DAY_START + 3 * HOUR });
			await createEntry(summed.id, { bucketId: first, startTime: DAY_START + 4 * HOUR, endTime: DAY_START + 5 * HOUR });
			await createEntry(summed.id, { bucketId: second, startTime: DAY_START + 6 * HOUR, endTime: DAY_START + 7 * HOUR });
			// Outside the window on the end-time rule, so it must not be counted.
			await createEntry(summed.id, { bucketId: second, startTime: DAY_END, endTime: DAY_END + 8 * HOUR });

			const totals = await repository.getBucketTotalsByEndTimeRange(summed.id, DAY_START, DAY_END);
			const byCode = new Map(totals.map((total) => [total.code, total]));

			expect(totals).toHaveLength(2);
			expect(byCode.get("AAA")!.totalDuration).toBe(3 * HOUR);
			expect(byCode.get("BBB")!.totalDuration).toBe(HOUR);
		});

		it("sums to a number, not the string SUM() over a bigint produces", async () => {
			// This one arrives at clients as `TotalDuration`, documented and
			// decoded as a number. Before this suite existed the repository
			// passed the driver's string straight through: the browser survived
			// on JavaScript's coercion in `/` and `-`, while a typed client
			// decoding `"10800"` into a number would not.
			const summed = await createUser();
			const bucket = await createBucket(summed.id, { code: "SUM" });
			await createEntry(summed.id, { bucketId: bucket, startTime: DAY_START + HOUR, endTime: DAY_START + 2 * HOUR });

			const totals = await repository.getBucketTotalsByEndTimeRange(summed.id, DAY_START, DAY_END);

			expect(typeof totals[0]!.totalDuration).toBe("number");
		});
	});

	describe("ownership", () => {
		it("will not read or delete another account's entry through the scoped methods", async () => {
			const theirEntry = await createEntry(otherUser.id, {
				bucketId: otherBucketId,
				startTime: DAY_START,
				endTime: DAY_START + HOUR,
			});

			expect(await repository.getEntryById(theirEntry, user.id)).toBeNull();

			// The scoped delete reports success either way — it is the `user_id`
			// in the WHERE clause, not the return value, that protects the row.
			await repository.deleteEntryById(theirEntry, user.id);

			expect(await repository.getEntryByIdUnscoped(theirEntry)).not.toBeNull();
		});
	});
});
