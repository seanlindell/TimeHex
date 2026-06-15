import type { User } from "#auth-utils";
import type { H3Event } from "h3";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export default async function (event: H3Event): Promise<User> {
	const authHeader = event.headers.get("Authorization");

	if (authHeader !== null) {
		const apiKeyService = event.context.container.resolve("apiKeyService");
		const auth = await apiKeyService.authenticateApiKey(authHeader);

		if (auth !== null) {
			if (auth.permission === "read_only" && MUTATING_METHODS.has(event.method.toUpperCase())) {
				throw createError({ statusCode: 403, statusMessage: "This API key is read-only" });
			}
			return { id: auth.id, username: auth.name, email: auth.email, emailVerified: auth.emailVerified };
		}
	}

	const { user } = await requireUserSession(event);
	return user;
}
