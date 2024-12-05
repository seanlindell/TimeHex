import { db } from "~/db/index";
import { users } from "~/db/schema";

export default defineEventHandler(async (event) => {
	console.log("Hello World!");

	await db.insert(users).values({
		name: "Sean Lindell",
		age: 25,
		email: "sean@lindell.dev",
	});

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Hello World!" }),
	};
});
