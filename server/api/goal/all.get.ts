import { db } from "~/db/index";
import { timeBuckets, timeGoals } from "~/db/schema";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const goals = await db
		.select()
		.from(timeGoals)
		.where(eq(timeGoals.user_id, user.id));

	return goals;
});
