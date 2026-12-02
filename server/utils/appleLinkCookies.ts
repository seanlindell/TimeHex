import { createHash } from "node:crypto";
import type { H3Event } from "h3";
import { resolveEffectiveSessionSecret } from "./sessionSecret";

// The cookies of the web Sign in with Apple flows, in one place so every set
// and delete uses the same attributes (a delete whose path or SameSite differs
// from the set does not clear the cookie in every browser).
//
// 1. `apple_link` — set by /api/auth/applelink (same-site, session present)
//    and bound to the verified OAuth `state` on GET /api/auth/appleweb, then
//    read by Apple's callback at POST /api/auth/appleweb. That callback is a
//    cross-site form_post, on which a Lax cookie is never sent, so this one
//    has to be SameSite=None (nuxt-auth-utils' own `nuxt-auth-state` cookie is
//    SameSite=None for the same reason). It is kept short (5 minutes),
//    path-scoped, state-bound, and cleared on every callback, error,
//    cancellation, sign-out, or fresh sign-in start.
// 2. `apple_signin` — positive sign-in intent set by /api/auth/applestart and
//    bound to the OAuth `state` on GET /api/auth/appleweb for the full
//    10-minute `nuxt-auth-state` window. Required before POST /api/auth/appleweb
//    may enter the sign-in/signup path, so an expired or missing `apple_link`
//    cookie can never fall through into signing in or creating an account.
// 3. `apple_link_pending` — set by the callback, carrying the account and the
//    verified Apple identity, read by /api/auth/applelinkfinish. That request
//    is a top-level GET in the same browser, so this one is SameSite=Lax, and
//    the session cookie arrives with it: the link is made only when the
//    signed-in account is still the one that started it (SEC2-1).

export const APPLE_LINK_COOKIE = "apple_link";
export const APPLE_LINK_MAX_AGE_SECONDS = 60 * 5;
export const APPLE_LINK_COOKIE_OPTIONS = {
	httpOnly: true,
	secure: true,
	sameSite: "none",
	path: "/api/auth/appleweb",
} as const;

export const APPLE_SIGNIN_COOKIE = "apple_signin";
export const APPLE_SIGNIN_MAX_AGE_SECONDS = 60 * 10;
export const APPLE_SIGNIN_COOKIE_OPTIONS = {
	httpOnly: true,
	secure: true,
	sameSite: "none",
	path: "/api/auth/appleweb",
} as const;

export const APPLE_LINK_PENDING_COOKIE = "apple_link_pending";
export const APPLE_LINK_PENDING_MAX_AGE_SECONDS = 60 * 2;
export const APPLE_LINK_FINISH_PATH = "/api/auth/applelinkfinish";
export const APPLE_LINK_PENDING_COOKIE_OPTIONS = {
	httpOnly: true,
	secure: true,
	sameSite: "lax",
	path: APPLE_LINK_FINISH_PATH,
} as const;

// Matches nuxt-auth-utils' `handleState(..., { sameSite: "none" })` cookie.
export const NUXT_AUTH_STATE_COOKIE = "nuxt-auth-state";
export const NUXT_AUTH_STATE_MAX_AGE_SECONDS = 60 * 10;
export const NUXT_AUTH_STATE_COOKIE_OPTIONS = {
	httpOnly: true,
	secure: true,
	sameSite: "none",
	path: "/",
} as const;

// Per-attempt cookies minted on GET /api/auth/appleweb and keyed by a hash of
// that attempt's OAuth `state`. Scoping each in-flight attempt to its own
// cookie names ensures a delayed callback or error response from an earlier
// tab can never delete a newer attempt's state, intent, or timezone cookies.
export const APPLE_ATTEMPT_COOKIE_OPTIONS = {
	httpOnly: true,
	secure: true,
	sameSite: "none",
	path: "/api/auth/appleweb",
} as const;

export function appleAttemptTag(state: string): string {
	return createHash("sha256").update(state).digest("base64url").slice(0, 16);
}

export function appleAttemptCookieNames(state: string) {
	const tag = appleAttemptTag(state);
	return {
		state: `apple_attempt_state_${tag}`,
		link: `apple_attempt_link_${tag}`,
		signin: `apple_attempt_signin_${tag}`,
		timezone: `apple_attempt_tz_${tag}`,
	};
}

/**
 * Reads the effective session signing secret (env var matching Nitro's prefix
 * when set, else `runtimeConfig.session.password`), matching `nuxt-auth-utils`
 * and `server/plugins/00.0.sessionSecret.ts`.
 */
export function getAppleSigningSecret(event: H3Event): string | null {
	const runtimeConfig = useRuntimeConfig(event);
	return resolveEffectiveSessionSecret(
		process.env,
		runtimeConfig.nitro?.envPrefix,
		runtimeConfig.session?.password,
	);
}
