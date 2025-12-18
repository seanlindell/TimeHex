import { db } from "#shared/db/index";
import { users } from "#shared/db/schema";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);

	await db
		.update(users)
		.set({
			api_key: null,
		})
		.where(eq(users.id, user.id));

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "API Key cleared" }),
	};
});
