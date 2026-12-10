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

/**
 * The gate a session request passes before anything else: the account the
 * cookie names must still exist and must not be suspended. Used by
 * `authorizeRequest` and by the handful of endpoints that authenticate with
 * `requireUserSession` directly (they are session-only by design, so they
 * can't just call it). Without this a suspended user could still reach them —
 * minting an API key or starting an account link — which would contradict
 * "suspension stops every request".
 *
 * A session cookie is sealed, not stored, so deleting an account cannot reach
 * the cookies its other browsers hold. This is where they stop: the account is
 * gone, so the request answers 401 (the credentials are dead, which is what
 * a 401 tells a client to act on) and the cookie is cleared, so the browser
 * shows the sign-in page on its next navigation. API keys need no such check:
 * they are rows, and the deletion removes them.
 */
export async function assertAccountActive(event: H3Event, userId: number): Promise<void> {
	const userService = resolve(event, "userService");
	const access = await userService.getAccountAccess(userId);
	if (!access.Exists) {
		await clearUserSession(event);
		throw createError({
			statusCode: 401,
			statusMessage: "This account no longer exists",
			data: { code: "account_deleted" },
		});
	}
	assertNotSuspended(access.SuspendedUntil);
}

/**
 * How a request was authorized. Most endpoints only need the user; the few
 * that write the session cookie, or ask for more than being signed in, need
 * to know whether a browser session or an API key is calling.
 */
export type AuthorizedRequest = {
	user: User;
	/** "session": the browser's session cookie. "apiKey": an `Authorization` key. */
	via: "session" | "apiKey";
	/** Epoch ms the session signed in; null for an API key or a session that does not say. */
	signedInAt: number | null;
	/**
	 * Seconds the session cookie was issued for at sign-in (`sessionMaxAge`);
	 * null for an API key, a browser-session cookie, or a session from before
	 * the field. A handler that rewrites the cookie passes it back, or the
	 * rewrite turns a persistent sign-in into one that ends with the browser.
	 */
	sessionMaxAge: number | null;
};

function parseSessionMaxAge(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function parseSignedInAt(value: unknown): number | null {
	if (!(typeof value === "string" || typeof value === "number" || value instanceof Date)) return null;
	const ms = new Date(value).getTime();
	return Number.isFinite(ms) ? ms : null;
}

export default async function (event: H3Event): Promise<User> {
	return (await authorizeRequestDetailed(event)).user;
}

/** `authorizeRequest`, plus how the request was authorized. */
export async function authorizeRequestDetailed(event: H3Event): Promise<AuthorizedRequest> {
	const authHeader = event.headers.get("Authorization");

	if (authHeader !== null) {
		const apiKeyService = resolve(event, "apiKeyService");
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
			return {
				user: { id: auth.id, username: auth.name, email: auth.email, emailVerified: auth.emailVerified },
				via: "apiKey",
				signedInAt: null,
				sessionMaxAge: null,
			};
		}
	}

	const session = await requireUserSession(event);
	const user = session.user;

	// The session cookie carries the identity but neither the suspension nor
	// whether the account still exists, so unlike the API-key branch above this
	// needs a lookup. It is a primary-key read on one column, and it is the
	// price of being able to stop an account that is already signed in.
	await assertAccountActive(event, user.id);

	// `signedInAt`, written only by the sign-in handlers. Not `loggedInAt`:
	// earlier releases rewrote that on every settings save, so on a session
	// from before this field it does not say when anyone last signed in. Such
	// a session reads as not recent, and its owner signs in again.
	return {
		user,
		via: "session",
		signedInAt: parseSignedInAt(session.signedInAt),
		sessionMaxAge: parseSessionMaxAge(session.sessionMaxAge),
	};
}
