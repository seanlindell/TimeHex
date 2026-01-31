import { db } from "#shared/db/index";
import { users } from "#shared/db/schema";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { email, password, rememberMe } = await readBody(event);

	if (!email || !password) {
		return {
			statusCode: 400,
			message: "Email and password are required"
		};
	}

	const user = await db
		.select({
			id: users.id,
			username: users.username,
			email: users.email,
			email_verified: users.email_verified,
			password: users.password,
			google_id: users.google_id,
		})
		.from(users)
		.where(eq(users.email, email));

	if (!user || !user[0]?.password) {
		return {
			statusCode: 401,
			message: "Invalid credentials"
		};
	}

	const validPassword = await verifyPassword(user[0].password, password);

	if (!validPassword) {
		return {
			statusCode: 401,
			message: "Invalid credentials"
		};
	}

	await setUserSession(event, {
		// User data
		user: {
			id: user[0].id,
			username: user[0].username,
			email: user[0].email,
			emailVerified: user[0].email_verified,
		},
		// Private data accessible only on server/ routes
		secure: {
			userId: user[0].id,
		},
		// Any extra fields for the session data
		loggedInAt: new Date(),
		loggedIn: true,
	},
	{
		maxAge: rememberMe ? 60 * 60 * 24 * 365 : undefined, // 30 days
	});

	return {
		statusCode: 200,
		message: "Login successful"
	};
});
