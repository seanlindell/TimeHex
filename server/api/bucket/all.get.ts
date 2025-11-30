import { db } from "~/db/index";
import { timeBuckets } from "~/db/schema";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const buckets = await db
		.select()
		.from(timeBuckets)
		.where(eq(timeBuckets.user_id, user.id))
		.orderBy(timeBuckets.code);

	return buckets;
});
