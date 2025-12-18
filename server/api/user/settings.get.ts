import { db } from "#shared/db/index";
import { settings } from "#shared/db/schema";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);

	const userSettings = await db
		.select()
		.from(settings)
		.where(eq(settings.user_id, user.id));

	return userSettings[0];
});
