// The cookies of the web "link Sign in with Apple" flow, in one place so every
// set and delete uses the same attributes (a delete whose path or SameSite
// differs from the set does not clear the cookie in every browser).
//
// 1. `apple_link` — set by /api/auth/applelink (same-site, session present),
//    read by Apple's callback at /api/auth/appleweb. That callback is a
//    cross-site form_post, on which a Lax cookie is never sent, so this one
//    has to be SameSite=None (nuxt-auth-utils' own OAuth state cookie is
//    SameSite=None for the same reason). It is kept short and path-scoped,
//    and every callback clears it, success or not.
// 2. `apple_link_pending` — set by the callback, carrying the account and the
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

export const APPLE_LINK_PENDING_COOKIE = "apple_link_pending";
export const APPLE_LINK_PENDING_MAX_AGE_SECONDS = 60 * 2;
export const APPLE_LINK_FINISH_PATH = "/api/auth/applelinkfinish";
export const APPLE_LINK_PENDING_COOKIE_OPTIONS = {
	httpOnly: true,
	secure: true,
	sameSite: "lax",
	path: APPLE_LINK_FINISH_PATH,
} as const;
