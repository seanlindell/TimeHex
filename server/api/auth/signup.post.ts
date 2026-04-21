import { db } from "#shared/db/index";
import { settings, timeZones } from "#shared/db/schema";
import { eq } from "drizzle-orm";
import createUser from "~/utils/server/createUser";

export default defineEventHandler(async (event) => {
	const { username, email, password, retypePassword, timezone, turnstileToken } = await readBody(event); // invitationCode

	const turnstileResponse = await verifyTurnstileToken(turnstileToken);

	return {
		statusCode: 403,
		body: JSON.stringify({ message: "Not accepting signups right now." }),
	}
	
	if (turnstileResponse.success === false) {
		return {
			statusCode: 403,
			body: JSON.stringify({ message: "Invalid Cloudflare Turnstile Attempt" }),
		}
	}

	// if (invitationCode != process.env.INVITATION_CODE) {
	// 	return {
	// 		statusCode: 403,
	// 		body: JSON.stringify({ message: "Invalid invitation code" }),
	// 	}
	// }

	if (password !== retypePassword) {
		return {
			statusCode: 400,
			body: JSON.stringify({ message: "Passwords do not match" }),
		}
	}

	const userId = await createUser({
		username: username,
		email: email,
		password: await hashPassword(password),
		timezone: timezone,
		googleId: undefined,
		emailVerified: false,
	});

	const matchingTimezone = await db
		.select()
		.from(timeZones)
		.where(eq(timeZones.name, timezone));
	const userTimezoneId =
		matchingTimezone.length > 0 ? matchingTimezone[0]!.id : 155;

	await db.insert(settings).values({
		user_id: userId,
		timezone_id: userTimezoneId,
		entry_fill_type: "end_time",
	});

	await setUserSession(event, {
		// User data
		user: {
			id: userId,
			username: username,
			email: email,
			emailVerified: false,
		},
		// Private data accessible only on server/ routes
		secure: {
			userId: userId,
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
