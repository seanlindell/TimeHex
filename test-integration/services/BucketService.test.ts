import { describe, it, expect, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import { countRows } from "../helpers/database";
import { resolve } from "../helpers/container";
import {
	createBucket,
	createDayRecord,
	createEntry,
	createFlow,
	createGoal,
	createTag,
	createUser,
	type TestUser,
} from "../helpers/factories";

/**
 * Buckets, and the two very different things "delete" means for one.
 *
 * The soft delete is a flag. The permanent delete is a transaction that reaches
 * into five other tables in an order the foreign keys have to accept — the same
 * shape of problem as account deletion, and equally invisible to mocks.
 */
describe("BucketService", () => {
	const bucketService = resolve("bucketService");
	const bucketRepository = resolve("bucketRepository");
	const tagRepository = resolve("tagRepository");

	let user: TestUser;

	beforeEach(async () => {
		user = await createUser();
	});

	// #292 (USE2-10): a bucket archived on another device while a form had
	// it open is not renamed behind the archive.
	describe("updateBucket", () => {
		it("renames an active bucket", async () => {
			const bucketId = await createBucket(user.id);

			expect(await bucketService.updateBucket(bucketId, user.id, "Renamed", undefined, undefined)).toEqual({ success: true, error: null });
			expect((await bucketRepository.getBucketByIdUnscoped(bucketId))?.name).toBe("Renamed");
		});

		it("refuses an archived bucket and leaves it as it was", async () => {
			const bucketId = await createBucket(user.id);
			const before = await bucketRepository.getBucketByIdUnscoped(bucketId);
			await bucketService.deleteBucket(bucketId, user.id);

			expect((await bucketService.updateBucket(bucketId, user.id, "Renamed", undefined, undefined)).success).toBe(false);
			expect((await bucketRepository.getBucketByIdUnscoped(bucketId))?.name).toBe(before?.name);
		});

		it("writes nothing to a bucket archived after it was read", async () => {
			const bucketId = await createBucket(user.id);
			await bucketService.deleteBucket(bucketId, user.id);

			expect(await bucketRepository.updateBucket(bucketId, { name: "Renamed", code: "RNM", color: "#000000" })).toBe(false);
			expect((await bucketRepository.getBucketByIdUnscoped(bucketId))?.name).not.toBe("Renamed");
		});
	});

	describe("deleteBucket", () => {
		it("hides the bucket without touching its entries", async () => {
			const bucketId = await createBucket(user.id);
			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });

			expect(await bucketService.deleteBucket(bucketId, user.id)).toBe(true);

			expect((await bucketService.getActiveBuckets(user.id)).map((bucket) => bucket.Id)).not.toContain(bucketId);
			expect((await bucketService.getDeletedBuckets(user.id)).map((bucket) => bucket.Id)).toContain(bucketId);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE id = ${entryId}`)).toBe(1);
		});

		it("refuses a bucket belonging to another account", async () => {
			const stranger = await createUser();
			const theirBucket = await createBucket(stranger.id);

			expect(await bucketService.deleteBucket(theirBucket, user.id)).toBe(false);
			expect((await bucketRepository.getBucketByIdUnscoped(theirBucket))?.deleted).toBe(false);
		});

		it("refuses to delete the same bucket twice", async () => {
			const bucketId = await createBucket(user.id);
			await bucketService.deleteBucket(bucketId, user.id);

			expect(await bucketService.deleteBucket(bucketId, user.id)).toBe(false);
		});
	});

	describe("permanentlyDeleteBucket", () => {
		it("only accepts a bucket that has already been soft-deleted", async () => {
			const bucketId = await createBucket(user.id);

			expect(await bucketService.permanentlyDeleteBucket(bucketId, user.id)).toBe(false);
			expect(await bucketRepository.getBucketByIdUnscoped(bucketId)).not.toBeNull();
		});

		it("takes the bucket's entries, their tags, its goal links and the day record cache with it", async () => {
			const bucketId = await createBucket(user.id, { deleted: true });
			const survivingBucketId = await createBucket(user.id);
			const tagId = await createTag(user.id);

			const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });
			const survivingEntryId = await createEntry(user.id, {
				bucketId: survivingBucketId,
				startTime: 1_700_007_200,
				endTime: 1_700_010_800,
			});
			await tagRepository.createEntryTags(entryId, [tagId]);
			await tagRepository.createEntryTags(survivingEntryId, [tagId]);

			const goalId = await createGoal(user.id, { bucketIds: [bucketId, survivingBucketId] });
			await createDayRecord(user.id, { date: "2023-11-14", goalId, duration: 3600 });

			expect(await bucketService.permanentlyDeleteBucket(bucketId, user.id)).toBe(true);

			expect(await bucketRepository.getBucketByIdUnscoped(bucketId)).toBeNull();
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE id = ${entryId}`)).toBe(0);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${entryId}`)).toBe(0);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_goal_buckets WHERE time_bucket_id = ${bucketId}`)).toBe(
				0,
			);

			// The cache is wiped wholesale rather than surgically, because the
			// deleted entries could have contributed to any day in history.
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(0);
			expect(
				await countRows(
					sql`SELECT COUNT(*) AS count FROM day_record_goal_instances WHERE day_record_id IN (SELECT id FROM day_records WHERE user_id = ${user.id})`,
				),
			).toBe(0);

			// Everything that merely shared the goal or the tag is still here.
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE id = ${survivingEntryId}`)).toBe(1);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${survivingEntryId}`)).toBe(1);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM tags WHERE id = ${tagId}`)).toBe(1);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_goals WHERE id = ${goalId}`)).toBe(1);
			expect(
				await countRows(sql`SELECT COUNT(*) AS count FROM time_goal_buckets WHERE time_bucket_id = ${survivingBucketId}`),
			).toBe(1);
		});

		it("stops the running flow when it is the one using the bucket", async () => {
			const bucketId = await createBucket(user.id, { deleted: true });
			const flowId = await createFlow(user.id, { bucketId, startTime: 1_700_000_000 });
			const tagId = await createTag(user.id);
			await tagRepository.createFlowTags(flowId, [tagId]);

			expect(await bucketService.permanentlyDeleteBucket(bucketId, user.id)).toBe(true);

			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_flows WHERE id = ${flowId}`)).toBe(0);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM flow_tags WHERE flow_id = ${flowId}`)).toBe(0);
		});

		it("leaves a flow running on a different bucket alone", async () => {
			const bucketId = await createBucket(user.id, { deleted: true });
			const otherBucketId = await createBucket(user.id);
			const flowId = await createFlow(user.id, { bucketId: otherBucketId, startTime: 1_700_000_000 });

			expect(await bucketService.permanentlyDeleteBucket(bucketId, user.id)).toBe(true);

			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_flows WHERE id = ${flowId}`)).toBe(1);
		});

		it("refuses a soft-deleted bucket belonging to another account", async () => {
			const stranger = await createUser();
			const theirBucket = await createBucket(stranger.id, { deleted: true });

			expect(await bucketService.permanentlyDeleteBucket(theirBucket, user.id)).toBe(false);
			expect(await bucketRepository.getBucketByIdUnscoped(theirBucket)).not.toBeNull();
		});
	});

	describe("restoreBucket", () => {
		it("brings a soft-deleted bucket back", async () => {
			const bucketId = await createBucket(user.id, { deleted: true });

			expect(await bucketService.restoreBucket(bucketId, user.id)).toBe(true);
			expect((await bucketService.getActiveBuckets(user.id)).map((bucket) => bucket.Id)).toContain(bucketId);
		});

		it("refuses a bucket that was never deleted", async () => {
			const bucketId = await createBucket(user.id);

			expect(await bucketService.restoreBucket(bucketId, user.id)).toBe(false);
		});
	});

	describe("getDeleteImpact", () => {
		it("counts what a permanent delete would take with it", async () => {
			const bucketId = await createBucket(user.id, { deleted: true });
			await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });
			await createEntry(user.id, { bucketId, startTime: 1_700_007_200, endTime: 1_700_010_800 });

			expect(await bucketService.getDeleteImpact(bucketId, user.id)).toEqual({ EntryCount: 2, HasRunningTimer: false });
		});

		it("reports when a running timer is on the archived bucket (USE-14)", async () => {
			const bucketId = await createBucket(user.id, { deleted: true });
			const otherBucketId = await createBucket(user.id, { deleted: true });
			await createFlow(user.id, { bucketId, startTime: 1_700_000_000 });

			expect(await bucketService.getDeleteImpact(bucketId, user.id)).toEqual({ EntryCount: 0, HasRunningTimer: true });
			expect(await bucketService.getDeleteImpact(otherBucketId, user.id)).toEqual({ EntryCount: 0, HasRunningTimer: false });
		});
	});
});
