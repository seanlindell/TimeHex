import { db } from "#shared/db/index";
import { apiKeys } from "#shared/db/schema";
import { and, eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);
	const body = await readBody(event);

	const id: number = body.id;

	if (!id) {
		throw createError({ statusCode: 400, statusMessage: "id is required" });
	}

	await db
		.delete(apiKeys)
		.where(and(eq(apiKeys.id, id), eq(apiKeys.user_id, user.id)));

	return { statusCode: 200 };
});
