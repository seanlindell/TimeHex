import { db } from "~/db/index";
import { timeEntries, timeBuckets } from "~/db/schema";
import { eq, gt, and, desc } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	// First second of the current day
	const startTimeStamp = Math.floor(Date.now() / 1000 - 24 * 60 * 60);

	const entries = await db
		.select()
		.from(timeEntries)
		.leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
		.where(
			and(
				eq(timeEntries.user_id, user.id),
				gt(timeEntries.start_time, startTimeStamp),
			),
		)
		.orderBy(desc(timeEntries.start_time));

	return entries;
});
