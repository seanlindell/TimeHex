import { timeBuckets } from "#shared/db/schema";
import { db } from "#shared/db/index";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, name, code, color } = await readBody(event);

	const bucket = await db
		.select()
		.from(timeBuckets)
		.where(eq(timeBuckets.id, id));

	if (bucket.length > 0 && bucket[0]!.user_id !== user.id) {
		return {
			statusCode: 401,
			body: JSON.stringify({
				message: "You are not authorized to edit this bucket",
			}),
		};
	}

	if (!bucket) {
		return {
			statusCode: 404,
			body: JSON.stringify({ message: "Bucket not found" }),
		};
	}

	await db
		.update(timeBuckets)
		.set({
			name: name,
			code: code,
			color: color,
		})
		.where(eq(timeBuckets.id, id));

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Bucket updated" }),
	};
});
