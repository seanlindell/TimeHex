import { timeBuckets, timeGoals } from "~/db/schema";
import { db } from "~/db/index";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, name, code, color, favorite } = await readBody(event);

	const goal = await db
		.select()
		.from(timeGoals)
		.where(eq(timeGoals.id, id));

	if (goal.length > 0 && goal[0].user_id !== user.id) {
		return {
			statusCode: 401,
			body: JSON.stringify({
				message: "You are not authorized to edit this goal",
			}),
		};
	}

	if (!goal) {
		return {
			statusCode: 404,
			body: JSON.stringify({ message: "Bucket not found" }),
		};
	}

	await db
		.update(timeGoals)
		.set({
			name: name,
			code: code,
			color: color,
      favorite: favorite,
		})
		.where(eq(timeGoals.id, id));

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Bucket updated" }),
	};
});
