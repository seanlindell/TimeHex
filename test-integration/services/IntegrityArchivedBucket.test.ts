import { expect, it } from "vitest";
import { resolve } from "../helpers/container";
import { createBucket, createFlow, createUser } from "../helpers/factories";

it("rejects starting a new timer with a bucket removed from the active catalog", async () => {
	const user = await createUser();
	const bucket = await createBucket(user.id, { code: "WRK" });
	const buckets = resolve("bucketService");
	const flows = resolve("flowService");

	expect(await buckets.deleteBucket(bucket, user.id)).toBe(true);
	expect(await buckets.getActiveBuckets(user.id)).toHaveLength(0);
	expect(await flows.newFlow(user.id, { code: "WRK", expectedStartTime: null })).toBe(false);
	expect(await flows.newFlow(user.id, { timeBucketId: bucket })).toBe(false);
});

it("keeps the running timer when a switch targets an archived bucket", async () => {
	const user = await createUser();
	const activeBucket = await createBucket(user.id);
	const archivedBucket = await createBucket(user.id);
	const flows = resolve("flowService");
	const startTime = Math.floor(Date.now() / 1000) - 60;
	await createFlow(user.id, { bucketId: activeBucket, startTime });
	expect(await resolve("bucketService").deleteBucket(archivedBucket, user.id)).toBe(true);

	expect(await flows.newFlow(user.id, { timeBucketId: archivedBucket })).toBe(false);
	expect(await flows.getCurrentFlow(user.id)).toMatchObject({ TimeBucketId: activeBucket, StartTime: startTime });
});

it("prefers an active bucket when its code was reused", async () => {
	const user = await createUser();
	const oldBucket = await createBucket(user.id, { code: "WRK" });
	const buckets = resolve("bucketService");
	const flows = resolve("flowService");
	expect(await buckets.deleteBucket(oldBucket, user.id)).toBe(true);
	const activeBucket = await createBucket(user.id, { code: "WRK" });
	const startTime = Math.floor(Date.now() / 1000) - 120;
	expect(await flows.newFlow(user.id, { code: "WRK", startTime })).toBe(true);
	expect(await flows.getCurrentFlow(user.id)).toMatchObject({ TimeBucketId: activeBucket });

	const other = await createBucket(user.id);
	expect(await flows.replaceFlow(user.id, { timeBucketId: other })).toBe(true);
	expect(await flows.splitFlow(user.id, { code: "WRK", splitTimestamp: startTime + 60 })).toBe(true);
	expect(await flows.getCurrentFlow(user.id)).toMatchObject({ TimeBucketId: activeBucket });
	expect(await flows.replaceFlow(user.id, { timeBucketId: other })).toBe(true);
	expect(await flows.replaceFlow(user.id, { code: "WRK" })).toBe(true);
	expect(await flows.getCurrentFlow(user.id)).toMatchObject({ TimeBucketId: activeBucket });
});

it.each(["id", "code"] as const)("allows split and replace to retain an archived current bucket by %s only", async (lookup) => {
	const user = await createUser();
	const current = await createBucket(user.id, { code: "CUR" });
	const other = await createBucket(user.id, { code: "OTH" });
	const startTime = Math.floor(Date.now() / 1000) - 120;
	const flows = resolve("flowService");
	const buckets = resolve("bucketService");
	await createFlow(user.id, { bucketId: current, startTime });
	expect(await buckets.deleteBucket(current, user.id)).toBe(true);
	expect(await buckets.deleteBucket(other, user.id)).toBe(true);

	const retain = lookup === "id" ? { timeBucketId: current } : { code: "CUR" };
	const move = lookup === "id" ? { timeBucketId: other } : { code: "OTH" };
	const splitTimestamp = startTime + 60;
	expect(await flows.replaceFlow(user.id, move)).toBe(false);
	expect(await flows.splitFlow(user.id, { ...move, splitTimestamp })).toBe(false);
	expect(await flows.getCurrentFlow(user.id)).toMatchObject({ TimeBucketId: current, StartTime: startTime });

	expect(await flows.replaceFlow(user.id, { ...retain, description: "Saved" })).toBe(true);
	expect(await flows.splitFlow(user.id, { ...retain, splitTimestamp })).toBe(true);
	expect(await flows.getCurrentFlow(user.id)).toMatchObject({ TimeBucketId: current, StartTime: splitTimestamp });
});
