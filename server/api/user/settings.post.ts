import { db } from "#shared/db/index";
import { settings, users, userTimezoneHistory } from "#shared/db/schema";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const { username, email,timeZoneId, entryFillType, percentage_calculation_type } = await readBody(event);

	const previousTimeZoneId = await db
		.select({
			timezone_id: settings.timezone_id,
		})
		.from(settings)
		.where(eq(settings.user_id, user.id));

	await db
		.update(settings)
		.set({
			timezone_id: timeZoneId,
			entry_fill_type: entryFillType,
			goal_percentage_calculation_type: percentage_calculation_type
		})
		.where(eq(settings.user_id, user.id));

	const markEmailVerified = user.emailVerified && user.email === email;

	await db
		.update(users)
		.set({ 
			username, 
			email: email.trim(),
			email_verified: markEmailVerified
		})
		.where(eq(users.id, user.id));

	await setUserSession(event, {
		user: {
			id: user.id,
			username: username,
			email: email,
			emailVerified: markEmailVerified,
		},
		secure: {
			userId: user.id,
		},
		loggedInAt: new Date(),
		loggedIn: true,
	});

	if (previousTimeZoneId[0].timezone_id !== timeZoneId) {
		await db.insert(userTimezoneHistory).values({
			user_id: user.id,
			timezone_id: timeZoneId,
			changed_at: Math.floor(Date.now() / 1000),
			changed_by: user.username,
		});
	}

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Settings updated" }),
	};
});
