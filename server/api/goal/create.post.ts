import { timeBuckets, timeGoals } from "~/db/schema";
import { db } from "~/db/index";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { name, code, color, favorite } = await readBody(event);

	await db.insert(timeGoals).values({
		user_id: user.id,
		name: name,
		code: code,
		color: color,
    	favorite: favorite,
	});

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Goal created" }),
	};
});
