import { timeEntries, timeFlows, timeBuckets, flowTags, entryTags } from "#shared/db/schema";
import { db } from "#shared/db/index";
import { eq, and } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	let {  timeBucketId } = await readBody(event);
	const { splitTimestamp, splitTimeAgo, description, code } = await readBody(event);

	// TODO: Validate all user inputs
	// TODO: Check if the timeBucketId belongs to the user

	if (timeBucketId == null) {
		const bucket = await db
			.select({
				id: timeBuckets.id,
				code: timeBuckets.code,
			})
			.from(timeBuckets)
			.where(and(eq(timeBuckets.user_id, user.id), eq(timeBuckets.code, code)));

		if (bucket.length > 0) {
			timeBucketId = bucket[0]!.id;
		}
	}

	const splitPoint =
		splitTimestamp ?? Math.floor(Date.now() / 1000) - splitTimeAgo;

	const currentFlow = await db
		.select({
			id: timeFlows.id,
			time_bucket_id: timeFlows.time_bucket_id,
			user_id: timeFlows.user_id,
			start_time: timeFlows.start_time,
			description: timeFlows.description,
		})
		.from(timeFlows)
		.where(eq(timeFlows.user_id, user.id));

	if (currentFlow.length > 0) {
		const newEntry = await db.insert(timeEntries).values({
			user_id: user.id,
			time_bucket_id: currentFlow[0]!.time_bucket_id,
			description: currentFlow[0]!.description,
			start_time: currentFlow[0]!.start_time,
			end_time: splitPoint,
		})
		.returning({ id: timeEntries.id });

		const currentFlowTags = await db
			.select()
			.from(flowTags)
			.where(eq(flowTags.flow_id, currentFlow[0]!.id));

		if (currentFlowTags != null && currentFlowTags.length > 0) {
			await db.insert(entryTags).values(
				currentFlowTags.map((tag) => ({
					entry_id: newEntry[0]!.id,
					tag_id: tag.tag_id,
				})),
			);
		}

		await db
			.update(timeFlows)
			.set({
				description: description,
				start_time: splitPoint,
				time_bucket_id: timeBucketId ?? currentFlow[0]!.time_bucket_id,
			})
			.where(eq(timeFlows.id, currentFlow[0]!.id));
	}

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Flow created" }),
	};
});
