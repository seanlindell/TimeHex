import type { User } from "#auth-utils";
import type { H3Event } from "h3";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Reject a suspended account. 403 rather than 401 on purpose: a 401 tells the
 * client its credentials are dead, and the iOS client answers one by signing
 * out — which would put a suspended user in a sign-in loop, because signing in
 * again succeeds and every subsequent call fails the same way. A 403 says
 * "authenticated, but not allowed", which is exactly what happened.
 *
 * `data.code` is what clients branch on: the read-only-key rejection below is
 * also a 403, and the two need different handling.
 */
function assertNotSuspended(suspendedUntil: number | null): void {
	if (suspendedUntil !== null && suspendedUntil > Date.now()) {
		throw createError({
			statusCode: 403,
			statusMessage: "This account is suspended",
			data: { code: "account_suspended", suspendedUntil: suspendedUntil },
		});
	}
}

export default async function (event: H3Event): Promise<User> {
	const authHeader = event.headers.get("Authorization");

	if (authHeader !== null) {
		const apiKeyService = event.context.container.resolve("apiKeyService");
		const auth = await apiKeyService.authenticateApiKey(authHeader);

		if (auth !== null) {
			assertNotSuspended(auth.suspendedUntil);

			if (auth.permission === "read_only" && MUTATING_METHODS.has(event.method.toUpperCase())) {
				throw createError({
					statusCode: 403,
					statusMessage: "This API key is read-only",
					data: { code: "read_only_key" },
				});
			}
			return { id: auth.id, username: auth.name, email: auth.email, emailVerified: auth.emailVerified };
		}
	}

	const { user } = await requireUserSession(event);

	// The session cookie carries the identity but not the suspension, so unlike
	// the API-key branch above this needs a lookup. It is a primary-key read on
	// one column, and it is the price of being able to stop an account that is
	// already signed in.
	const userService = event.context.container.resolve("userService");
	assertNotSuspended(await userService.getActiveSuspension(user.id));

	return user;
}
