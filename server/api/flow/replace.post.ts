import { timeFlows, timeBuckets, flowTags } from "#shared/db/schema";
import { db } from "#shared/db/index";
import { eq, and } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	let { timeBucketId } = await readBody(event);
	const { description, startTime, code, newTags } = await readBody(event);

	// TODO: Validate all user inputs
	// TODO: Check if the timeBucketId belongs to the user

	if (timeBucketId == null && code == null) {
		return {
			statusCode: 400,
			body: JSON.stringify({ message: "Invalid time bucket ID" }),
		};
	}

	if (timeBucketId == null) {
		const bucket = await db
			.select({
				id: timeBuckets.id,
				code: timeBuckets.code,
			})
			.from(timeBuckets)
			.where(and(eq(timeBuckets.user_id, user.id), eq(timeBuckets.code, code)));

		if (bucket.length < 1) {
			return {
				statusCode: 404,
				body: JSON.stringify({ message: "Bucket not found" }),
			};
		}

		timeBucketId = bucket[0]!.id;
	}

	if (startTime == null) {
		const currentFlow = await db
			.update(timeFlows)
			.set({
				description: description,
				time_bucket_id: timeBucketId,
			})
			.where(eq(timeFlows.user_id, user.id))
			.returning({ id: timeFlows.id });

		if (newTags != null && newTags.length > 0) {
			await db
				.delete(flowTags)
				.where(eq(flowTags.flow_id, currentFlow[0]!.id));

			await db.insert(flowTags).values(
				newTags.map((tag: tagType) => ({
					flow_id: currentFlow[0]!.id,
					tag_id: tag,
				})),
			);
		}

		return {
			statusCode: 200,
			body: JSON.stringify({ message: "Flow updated" }),
		};
	}

	const currentFlow = await db
		.update(timeFlows)
		.set({
			description: description,
			start_time: startTime,
			time_bucket_id: timeBucketId,
		})
		.where(eq(timeFlows.user_id, user.id))
		.returning({ id: timeFlows.id });

	if (newTags != null) {
		await db
			.delete(flowTags)
			.where(eq(flowTags.flow_id, currentFlow[0]!.id));

		await db.insert(flowTags).values(
			newTags.map((tag: tagType) => ({
				flow_id: currentFlow[0]!.id,
				tag_id: tag,
			})),
		);
	}

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Flow updated" }),
	};
});
