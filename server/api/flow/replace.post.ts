import { timeFlows, timeBuckets } from "#shared/db/schema";
import { db } from "#shared/db/index";
import { eq, and } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	let { timeBucketId } = await readBody(event);
	const { description, startTime, code } = await readBody(event);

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

		timeBucketId = bucket[0].id;
	}

	if (startTime == null) {
		await db
			.update(timeFlows)
			.set({
				description: description,
				time_bucket_id: timeBucketId,
			})
			.where(eq(timeFlows.user_id, user.id));

		return {
			statusCode: 200,
			body: JSON.stringify({ message: "Flow updated" }),
		};
	}

	await db
		.update(timeFlows)
		.set({
			description: description,
			start_time: startTime,
			time_bucket_id: timeBucketId,
		})
		.where(eq(timeFlows.user_id, user.id));

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Flow updated" }),
	};
});
