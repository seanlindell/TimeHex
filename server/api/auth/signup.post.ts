import { db } from "~/db/index";
import { users } from "~/db/schema";

export default defineEventHandler(async (event) => {
	const { username, email, password } = await readBody(event);

	await db.insert(users).values({
		username: username,
		email: email,
		password: await hashPassword(password),
	});

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Login successful" }),
	};
});
