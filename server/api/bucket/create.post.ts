import { timeBuckets } from "#shared/db/schema";
import { db } from "#shared/db/index";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { name, code, color } = await readBody(event);

	await db.insert(timeBuckets).values({
		user_id: user.id,
		name: name,
		code: code,
		color: color,
	});

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Bucket created" }),
	};
});
