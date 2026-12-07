import { describe, it, expect, beforeAll } from "vitest";
import { EntryRepository } from "~~/app/utils/server/repositories/EntryRepository";
import { createBucket, createEntry, createUser, type TestUser } from "../helpers/factories";

/**
 * The entry queries against real SQL.
 *
 * Two things here are invisible to a mocked repository test. The first is where
 * a range actually stops: only PostgreSQL can settle which rows a given pair of
 * bounds returns. Which day owns an entry is decided by
 * `services/entryOwnership.ts` from the candidates these reads return, so what
 * matters here is that the candidates are a superset of every ownership mode
 * and that the bucket-total reads split them without overlap or gap. The
 * second is what the driver hands back: `bigint` columns arrive as strings, so
 * an aggregate over one is a string too unless something converts it.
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

	it("matches exact times within one account and bucket in ascending ID order", async () => {
		const owner = await createUser();
		const bucket = await createBucket(owner.id);
		const secondBucket = await createBucket(owner.id);
		const interval = { bucketId: bucket, startTime: DAY_START, endTime: DAY_END };
		const first = await createEntry(owner.id, interval);
		await createEntry(owner.id, { ...interval, bucketId: secondBucket });
		await createEntry(owner.id, { ...interval, startTime: DAY_START + 1 });
		await createEntry(owner.id, { ...interval, endTime: DAY_END - 1 });
		const second = await createEntry(owner.id, interval);

		const match = { user_id: owner.id, time_bucket_id: bucket, start_time: DAY_START, end_time: DAY_END };
		expect((await repository.getEntriesWithSameTimes(match)).map(({ id }) => id)).toEqual([first, second]);
		expect(await repository.getEntriesWithSameTimes({ ...match, user_id: otherUser.id })).toEqual([]);
	});

	describe("getEntriesWithBucketOverlappingRange", () => {
		it("returns what overlaps the range, and nothing that only touches one of its ends", async () => {
			// `end_time > rangeStart` and `start_time < rangeEnd`. Every
			// ownership mode files under a range only entries that overlap it:
			// one ending exactly at its start finished the day before, and one
			// starting exactly at its end starts the day after.
			const touchesStart = await createEntry(user.id, { bucketId, startTime: DAY_START - HOUR, endTime: DAY_START });
			const touchesEnd = await createEntry(user.id, { bucketId, startTime: DAY_END, endTime: DAY_END + HOUR });
			const crossesStart = await createEntry(user.id, { bucketId, startTime: DAY_START - HOUR, endTime: DAY_START + 1 });
			const crossesEnd = await createEntry(user.id, { bucketId, startTime: DAY_END - 1, endTime: DAY_END + HOUR });
			// This is what `split_time` accounting needs: an entry running from
			// yesterday evening into tomorrow morning still has time inside
			// today, even though neither of its ends is in range.
			const spanning = await createEntry(user.id, { bucketId, startTime: DAY_START - 5 * HOUR, endTime: DAY_END + 5 * HOUR });
			const lastSecond = await createEntry(user.id, { bucketId, startTime: DAY_END - HOUR, endTime: DAY_END - 1 });

			const ids = (await repository.getEntriesWithBucketOverlappingRange(user.id, DAY_START, DAY_END)).map((entry) => entry.id);

			expect(ids).toEqual(expect.arrayContaining([crossesStart, crossesEnd, spanning, lastSecond]));
			expect(ids).not.toContain(touchesStart);
			expect(ids).not.toContain(touchesEnd);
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

			const found = await repository.getEntriesWithBucketOverlappingRange(user.id, DAY_START, DAY_END);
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

			const found = await repository.getEntriesWithBucketOverlappingRange(user.id, DAY_START, DAY_END);

			expect(found.map((entry) => entry.id)).not.toContain(theirs);
		});
	});

	// Review pass 2, finding 4. These rows end more than LONG_ENTRY_SECONDS
	// after the range (and after the first-ending entry), so only the long-
	// entry branch of each query, through the partial index, can return them.
	describe("entries longer than a day", () => {
		const DAY = 24 * HOUR;

		it("finds an entry spanning the range from far either side, once, in the overlap and crossing reads", async () => {
			const spanner = await createUser();
			const spannerBucket = await createBucket(spanner.id);
			const spanning = await createEntry(spanner.id, { bucketId: spannerBucket, startTime: DAY_START - 3 * DAY, endTime: DAY_END + 3 * DAY });
			const inside = await createEntry(spanner.id, { bucketId: spannerBucket, startTime: DAY_START + HOUR, endTime: DAY_START + 2 * HOUR });

			const overlapping = (await repository.getEntriesWithBucketOverlappingRange(spanner.id, DAY_START, DAY_END)).map((entry) => entry.id);
			const crossing = (await repository.getEntriesWithBucketCrossingRange(spanner.id, DAY_START, DAY_END)).map((entry) => entry.id);
			const within = await repository.getBucketTotalsWithinRange(spanner.id, DAY_START, DAY_END);

			expect(overlapping).toEqual([spanning, inside]);
			expect(crossing).toEqual([spanning]);
			expect(within[0]!.totalDuration).toBe(HOUR);
		});

		it("takes the earliest start from a long entry ending well after the first-ending one", async () => {
			const early = await createUser();
			const earlyBucket = await createBucket(early.id);
			await createEntry(early.id, { bucketId: earlyBucket, startTime: DAY_START, endTime: DAY_START + HOUR });
			await createEntry(early.id, { bucketId: earlyBucket, startTime: DAY_START - 10 * DAY, endTime: DAY_START + 5 * DAY });

			expect(await repository.getFirstEntryTimes(early.id)).toEqual({ start: DAY_START - 10 * DAY, end: DAY_START + HOUR });
		});
	});

	describe("bigint columns", () => {
		it("returns the earliest start and end times as numbers, not the strings the driver produces", async () => {
			const scoped = await createUser();
			const scopedBucket = await createBucket(scoped.id);
			// The earliest start and the earliest end belong to different entries.
			await createEntry(scoped.id, { bucketId: scopedBucket, startTime: DAY_START, endTime: DAY_START + 3 * HOUR });
			await createEntry(scoped.id, { bucketId: scopedBucket, startTime: DAY_START + HOUR, endTime: DAY_START + 2 * HOUR });

			const first = await repository.getFirstEntryTimes(scoped.id);

			// `MIN()` over a bigint arrives as "1700003600". Callers compare it
			// to an epoch number and bucket it into a day, so the coercion in the
			// repository is load-bearing.
			expect(first).toEqual({ start: DAY_START, end: DAY_START + 2 * HOUR });
			expect(typeof first!.start).toBe("number");
		});

		it("has no earliest times for an account with no entries", async () => {
			const empty = await createUser();

			expect(await repository.getFirstEntryTimes(empty.id)).toBeNull();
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

	describe("getBucketTotalsWithinRange and getEntriesWithBucketCrossingRange", () => {
		it("sums each bucket's entries lying wholly inside the window, and hands back the ones crossing its edges", async () => {
			const summed = await createUser();
			const first = await createBucket(summed.id, { code: "AAA" });
			const second = await createBucket(summed.id, { code: "BBB" });

			await createEntry(summed.id, { bucketId: first, startTime: DAY_START, endTime: DAY_START + 2 * HOUR });
			await createEntry(summed.id, { bucketId: first, startTime: DAY_START + 4 * HOUR, endTime: DAY_START + 5 * HOUR });
			await createEntry(summed.id, { bucketId: second, startTime: DAY_END - HOUR, endTime: DAY_END });
			// Crossing an edge: its share depends on the ownership mode.
			const crossesStart = await createEntry(summed.id, { bucketId: second, startTime: DAY_START - HOUR, endTime: DAY_START + HOUR });
			const crossesEnd = await createEntry(summed.id, { bucketId: first, startTime: DAY_END - HOUR, endTime: DAY_END + HOUR });
			// Touching the window only, so neither read returns them.
			await createEntry(summed.id, { bucketId: second, startTime: DAY_START - HOUR, endTime: DAY_START });
			await createEntry(summed.id, { bucketId: second, startTime: DAY_END, endTime: DAY_END + 8 * HOUR });

			const totals = await repository.getBucketTotalsWithinRange(summed.id, DAY_START, DAY_END);
			const byCode = new Map(totals.map((total) => [total.code, total]));
			const crossing = await repository.getEntriesWithBucketCrossingRange(summed.id, DAY_START, DAY_END);

			expect(totals).toHaveLength(2);
			expect(byCode.get("AAA")!.totalDuration).toBe(3 * HOUR);
			expect(byCode.get("BBB")!.totalDuration).toBe(HOUR);
			expect(crossing.map((entry) => entry.id)).toEqual([crossesStart, crossesEnd]);
			expect(crossing[1]!.time_bucket_code).toBe("AAA");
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

			const totals = await repository.getBucketTotalsWithinRange(summed.id, DAY_START, DAY_END);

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
