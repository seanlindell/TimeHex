import { db } from "#shared/db/index";
import { apiKeys } from "#shared/db/schema";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);

	const keys = await db
		.select({
			id: apiKeys.id,
			name: apiKeys.name,
			permission: apiKeys.permission,
			created_at: apiKeys.created_at,
		})
		.from(apiKeys)
		.where(eq(apiKeys.user_id, user.id));

	return keys;
});
