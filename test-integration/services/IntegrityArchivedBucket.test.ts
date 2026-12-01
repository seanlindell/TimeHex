import { expect, it } from "vitest";
import { resolve } from "../helpers/container";
import { createBucket, createUser } from "../helpers/factories";

it("rejects starting a new timer with a bucket removed from the active catalog", async () => {
	const user = await createUser();
	const bucket = await createBucket(user.id, { code: "WRK" });
	const buckets = resolve("bucketService");
	const flows = resolve("flowService");

	expect(await buckets.deleteBucket(bucket, user.id)).toBe(true);
	expect(await buckets.getActiveBuckets(user.id)).toHaveLength(0);
	expect(await flows.newFlow(user.id, { code: "WRK", expectedStartTime: null })).toBe(false);
});
