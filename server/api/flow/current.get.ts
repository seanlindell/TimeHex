import { db } from "~/db/index";
import { timeBuckets, timeFlows } from "~/db/schema";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const flow = await db
		.select()
		.from(timeFlows)
		.where(eq(timeFlows.user_id, user.id))
		.leftJoin(timeBuckets, eq(timeFlows.time_bucket_id, timeBuckets.id))
		.limit(1);

	if (flow.length < 1) {
		return null;
	}

	return flow[0];
});
