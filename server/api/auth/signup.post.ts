import { db } from "~/db/index";
import { users } from "~/db/schema";

export default defineEventHandler(async (event) => {
	const { name, email, password } = await readBody(event);

	await db.insert(users).values({
		name: name,
		email: email,
		password: await hashPassword(password),
	});

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Login successful" }),
	};
});
