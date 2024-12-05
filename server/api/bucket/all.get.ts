import { db } from "~/db/index";
import { timeBuckets } from "~/db/schema";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);

	const buckets = await db
		.select()
		.from(timeBuckets)
		.where(eq(timeBuckets.user_id, user.id));

	return buckets;
});
