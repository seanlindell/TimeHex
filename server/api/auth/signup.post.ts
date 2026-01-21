import { db } from "#shared/db/index";
import { users, settings, timeZones } from "#shared/db/schema";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { username, email, password, retypePassword, timezone, invitationCode, turnstileToken } = await readBody(event);

	const turnstileResponse = await verifyTurnstileToken(turnstileToken);
	console.log(turnstileResponse);
	if (turnstileResponse.success === false) {
		return {
			statusCode: 403,
			body: JSON.stringify({ message: "Invalid Cloudflare Turnstile Attempt" }),
		}
	}

	if (invitationCode != process.env.INVITATION_CODE) {
		return {
			statusCode: 403,
			body: JSON.stringify({ message: "Invalid invitation code" }),
		}
	}

	if (password !== retypePassword) {
		return {
			statusCode: 400,
			body: JSON.stringify({ message: "Passwords do not match" }),
		}
	}

	const user = await db
		.insert(users)
		.values({
			username: username,
			email: email,
			password: await hashPassword(password),
		})
		.returning({ id: users.id });

	const matchingTimezone = await db
		.select()
		.from(timeZones)
		.where(eq(timeZones.name, timezone));
	const userTimezoneId =
		matchingTimezone.length > 0 ? matchingTimezone[0].id : 155;

	await db.insert(settings).values({
		user_id: user[0].id,
		timezone_id: userTimezoneId,
		entry_fill_type: "end_time",
	});

	await setUserSession(event, {
		// User data
		user: {
			id: user[0].id,
			username: username,
			email: email,
		},
		// Private data accessible only on server/ routes
		secure: {
			userId: user[0].id,
		},
		// Any extra fields for the session data
		loggedInAt: new Date(),
		loggedIn: true,
	});

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Signup successful" }),
	};
});
