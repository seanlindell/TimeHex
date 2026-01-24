import { db } from "#shared/db/index";
import { settings, users } from "#shared/db/schema";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);

	const userSettings = await db
		.select({
			username: users.username,
			email: users.email,
			emailVerified: users.email_verified,
			timezone_id: settings.timezone_id,
			entry_fill_type: settings.entry_fill_type,
			goal_percentage_calculation_type: settings.goal_percentage_calculation_type
		})
		.from(settings)
		.leftJoin(users, eq(settings.user_id, users.id))
		.where(eq(settings.user_id, user.id));

	return userSettings[0];
});
