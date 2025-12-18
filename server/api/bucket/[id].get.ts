import { db } from "#shared/db/index";
import { timeBuckets } from "#shared/db/schema";
import { eq, and } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const params = event.context.params;

	// Validate the ID as an integer
	if (
		params != undefined &&
		params["id"] !== undefined &&
		!Number.isInteger(Number(params.id))
	) {
		throw createError({ statusCode: 400, message: "Invalid user ID" });
	}

	const bucket = await db
		.select()
		.from(timeBuckets)
		.where(
			and(
				eq(timeBuckets.id, Number(params?.id)),
				eq(timeBuckets.user_id, user.id),
			),
		);

	if (bucket.length < 1) {
		return {
			statusCode: 401,
			body: JSON.stringify({
				message: "You are not authorized to edit this bucket",
			}),
		};
	}

	return bucket[0];
});
