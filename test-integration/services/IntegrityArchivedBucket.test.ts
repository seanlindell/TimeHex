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
