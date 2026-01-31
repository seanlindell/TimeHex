import type { User } from "#auth-utils";
import type { H3Event } from "h3";
import { db } from "#shared/db/index";
import { users } from "#shared/db/schema";
import { eq } from "drizzle-orm";

export default async function (event: H3Event): Promise<User> {
	const apiKey = event.headers.get("Authorization");
	if (apiKey !== null) {
		const user = await db
			.select({
				id: users.id,
				name: users.username,
				email: users.email,
				emailVerified: users.email_verified,
				google_id: users.google_id,
			})
			.from(users)
			.where(eq(users.api_key, apiKey));

		if (user.length > 0) {
			const returnUser: User = {
				id: user[0]!.id,
				username: user[0]!.name,
				email: user[0]!.email,
				emailVerified: user[0]!.emailVerified,
			};

			return returnUser;
		}
	}

	const { user } = await requireUserSession(event);

	return user;
}
