import type { User } from "#auth-utils";
import type { H3Event } from "h3";
import { db } from "#shared/db/index";
import { users, apiKeys } from "#shared/db/schema";
import { eq } from "drizzle-orm";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export default async function (event: H3Event): Promise<User> {
	const authHeader = event.headers.get("Authorization");

	if (authHeader !== null) {
		const result = await db
			.select({
				id: users.id,
				name: users.username,
				email: users.email,
				emailVerified: users.email_verified,
				permission: apiKeys.permission,
			})
			.from(apiKeys)
			.innerJoin(users, eq(apiKeys.user_id, users.id))
			.where(eq(apiKeys.key, authHeader));

		if (result.length > 0) {
			const row = result[0]!;
			if (row.permission === "read_only" && MUTATING_METHODS.has(event.method.toUpperCase())) {
				throw createError({ statusCode: 403, statusMessage: "This API key is read-only" });
			}
			return { id: row.id, username: row.name, email: row.email, emailVerified: row.emailVerified };
		}
	}

	const { user } = await requireUserSession(event);
	return user;
}
