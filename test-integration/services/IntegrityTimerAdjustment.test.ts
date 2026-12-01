import { expect, it } from "vitest";
import { resolve } from "../helpers/container";
import { createBucket, createFlow, createTag, createUser } from "../helpers/factories";

it("preserves the newly started timer when an older timer's adjustment arrives late", async () => {
	const user = await createUser();
	const oldBucket = await createBucket(user.id);
	const newBucket = await createBucket(user.id);
	const oldTag = await createTag(user.id);
	const now = Math.floor(Date.now() / 1000);
	const oldStart = now - 3600;
	const newStart = now - 60;
	await createFlow(user.id, { bucketId: oldBucket, startTime: oldStart });

	const service = resolve("flowService");
	const opened = await service.getCurrentFlow(user.id);
	expect(await service.newFlow(user.id, {
		timeBucketId: newBucket, startTime: newStart, expectedStartTime: oldStart, description: "New work",
	})).toBe(true);

	// The adjustment needs a precondition distinct from the new start value.
	const adjustment = {
		expectedStartTime: opened.StartTime,
		timeBucketId: opened.TimeBucketId,
		startTime: oldStart - 300,
		description: "Edited previous timer",
		newTags: [oldTag],
	};
	await service.replaceFlow(user.id, adjustment);
	expect(await service.getCurrentFlow(user.id)).toMatchObject({
		TimeBucketId: newBucket, StartTime: newStart, Description: "New work",
	});
});
