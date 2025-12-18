import { db } from "#shared/db/index";
import { users } from "#shared/db/schema";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);

	const newKey = crypto.randomUUID();

	await db
		.update(users)
		.set({
			api_key: newKey,
		})
		.where(eq(users.id, user.id));

	return newKey;
});
