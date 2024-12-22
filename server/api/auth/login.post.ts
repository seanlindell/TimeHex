import { db } from "~/db/index";
import { users } from "~/db/schema";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { email, password } = await readBody(event);

	const user = await db
		.select({
			id: users.id,
			username: users.username,
			email: users.email,
			password: users.password,
		})
		.from(users)
		.where(eq(users.email, email));

	if (!user || !user[0]?.password) {
		return {
			statusCode: 401,
			body: JSON.stringify({ message: "Invalid credentials" }),
		};
	}

	const validPassword = await verifyPassword(user[0].password, password);

	if (!validPassword) {
		return {
			statusCode: 401,
			body: JSON.stringify({ message: "Invalid credentials" }),
		};
	}

	await setUserSession(event, {
		// User data
		user: {
			id: user[0].id,
			username: user[0].username,
			email: user[0].email,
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
		body: JSON.stringify({ message: "Hello World!" }),
	};
});
