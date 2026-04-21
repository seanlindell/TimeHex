import { timeEntries, timeFlows, timeBuckets, flowTags, entryTags } from "#shared/db/schema";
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
		const currentFlowTags = await db
			.select()
			.from(flowTags)
			.where(eq(flowTags.flow_id, currentFlow[0]!.id));

		const timeEntry = await db.insert(timeEntries).values({
			user_id: user.id,
			time_bucket_id: currentFlow[0]!.time_bucket_id,
			description: currentFlow[0]!.description,
			start_time: currentFlow[0]!.start_time,
			end_time: Math.floor(Date.now() / 1000),
		}).returning({ id: timeEntries.id });

		await db
			.delete(flowTags)
			.where(eq(flowTags.flow_id, currentFlow[0]!.id));

		if (currentFlowTags.length > 0) {
			await db.insert(entryTags).values(
				currentFlowTags.map((tag) => ({
					entry_id: timeEntry[0]!.id,
					tag_id: tag.tag_id,
				})),
			);
		}

		await db
			.update(timeFlows)
			.set({
				description: description ?? "",
				start_time: startTime ?? Math.floor(Date.now() / 1000),
				time_bucket_id: timeBucketId,
			})
			.where(eq(timeFlows.id, currentFlow[0]!.id));

		if (newTags != null && newTags.length > 0) {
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

	const timeflow = await db.insert(timeFlows).values({
		user_id: user.id,
		time_bucket_id: timeBucketId,
		description: description ?? "",
		start_time: startTime ?? Math.floor(Date.now() / 1000),
	})
	.returning({ id: timeFlows.id });

	if (newTags != null && newTags.length > 0) {
		await db.insert(flowTags).values(
			newTags.map((tag: tagType) => ({
				flow_id: timeflow[0]!.id,
				tag_id: tag,
			})),
		);
	}

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Flow created" }),
	};
});
