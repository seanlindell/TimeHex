import { db } from "#shared/db/index";
import { apiKeys } from "#shared/db/schema";

export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);
	const body = await readBody(event);

	const name: string = body.name;
	const permission: "read_only" | "edit" = body.permission;

	if (!name || !permission || !["read_only", "edit"].includes(permission)) {
		throw createError({ statusCode: 400, statusMessage: "name and permission are required" });
	}

	const newKey = crypto.randomUUID();

	const [inserted] = await db
		.insert(apiKeys)
		.values({
			user_id: user.id,
			key: newKey,
			name,
			permission,
			created_at: Date.now(),
		})
		.returning({ id: apiKeys.id });

	return { id: inserted!.id, key: newKey };
});
