import { timeBuckets } from "#shared/db/schema";
import { db } from "#shared/db/index";
import { eq, and } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id } = await readBody(event);

	const bucket = await db
		.select()
		.from(timeBuckets)
		.where(
			and(
				eq(timeBuckets.id, id),
				eq(timeBuckets.user_id, user.id),
				eq(timeBuckets.deleted, false),
			),
		);

	if (bucket.length > 0 && bucket[0]!.user_id !== user.id) {
		return {
			statusCode: 403,
			body: JSON.stringify({
				message: "You are not authorized to delete this bucket",
			}),
		};
	}

	if (!bucket) {
		return {
			statusCode: 404,
			message: "Bucket not found",
		};
	}

	await db
		.update(timeBuckets)
		.set({
			deleted: true,
		})
		.where(
			and(
				eq(timeBuckets.id, id),
				eq(timeBuckets.user_id, user.id),
				eq(timeBuckets.deleted, false),
			),
		);

	return {
		statusCode: 200,
		message: "Bucket deleted",
	};
});