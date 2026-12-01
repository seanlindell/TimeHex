import { afterEach, expect, it, vi } from "vitest";
import { resolve } from "../helpers/container";
import { createBucket, createFlow, createTag, createUser } from "../helpers/factories";

afterEach(() => vi.restoreAllMocks());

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

	const successor = await service.getCurrentFlow(user.id);
	expect(successor.Id).not.toBe(opened.Id);

	// The adjustment needs a precondition distinct from the new start value.
	const adjustment = {
		expectedFlowId: opened.Id!,
		timeBucketId: opened.TimeBucketId,
		startTime: oldStart - 300,
		description: "Edited previous timer",
		newTags: [oldTag],
	};
	expect(await service.replaceFlow(user.id, adjustment)).toBe(false);
	expect(await service.getCurrentFlow(user.id)).toMatchObject({
		TimeBucketId: newBucket, StartTime: newStart, Description: "New work", Tags: [],
	});
});

it.each(["same-second switch", "split"] as const)("gives a %s a new adjustment target", async (operation) => {
	const user = await createUser();
	const bucket = await createBucket(user.id);
	const tag = await createTag(user.id);
	const now = Math.floor(Date.now() / 1000);
	vi.spyOn(Date, "now").mockReturnValue(now * 1000);
	const start = operation === "split" ? now - 60 : now;
	const flows = resolve("flowService");
	expect(await flows.newFlow(user.id, { timeBucketId: bucket, startTime: start, newTags: [tag] })).toBe(true);
	const before = await flows.getCurrentFlow(user.id);
	if (operation === "split") {
		expect(await flows.splitFlow(user.id, { splitTimestamp: start + 30 })).toBe(true);
	} else {
		expect(await flows.newFlow(user.id, { timeBucketId: bucket, newTags: [tag] })).toBe(true);
	}
	const after = await flows.getCurrentFlow(user.id);
	expect(after.Id).not.toBe(before.Id);
	expect(after.StartTime).toBe(operation === "split" ? start + 30 : start);
	expect(after.Tags).toEqual([tag]);
	expect(await flows.replaceFlow(user.id, { timeBucketId: bucket, expectedFlowId: before.Id!, newTags: [] })).toBe(false);
	expect(await flows.replaceFlow(user.id, { timeBucketId: bucket, expectedFlowId: after.Id!, newTags: [] })).toBe(true);
	expect(await flows.getCurrentFlow(user.id)).toMatchObject({ Id: after.Id, Tags: [] });
});
