import {
	APPLE_LINK_COOKIE,
	APPLE_LINK_COOKIE_OPTIONS,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_COOKIE_OPTIONS,
	APPLE_SIGNIN_COOKIE,
	APPLE_SIGNIN_COOKIE_OPTIONS,
	APPLE_SIGNIN_MAX_AGE_SECONDS,
	NUXT_AUTH_STATE_COOKIE,
	NUXT_AUTH_STATE_COOKIE_OPTIONS,
	getAppleSigningSecret,
} from "~~/server/utils/appleLinkCookies";
import { stashOAuthSignupTimezone } from "~~/server/utils/oauthSignupTimezone";

// Starts a web Sign in with Apple login/signup flow (mirrors googlestart.get.ts).
// Clears any abandoned link/state cookies, sets a positive sign-in intent
// cookie so POST /api/auth/appleweb only signs in when the ceremony explicitly
// started as sign-in (never when an expired link cookie dropped out, SEC2-1),
// and stashes the browser's signup timezone.
export default defineEventHandler(async (event) => {
	deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);
	deleteCookie(event, NUXT_AUTH_STATE_COOKIE, NUXT_AUTH_STATE_COOKIE_OPTIONS);

	if (!isAppleWebOAuthConfigured()) {
		deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);
		return sendRedirect(event, "/login?error=apple_oauth_failed");
	}

	const appleAuthService = resolve(event, "appleAuthService");
	const signinToken = await appleAuthService.createSigninToken(
		undefined,
		APPLE_SIGNIN_MAX_AGE_SECONDS,
		getAppleSigningSecret(event),
	);
	if (signinToken == null) {
		deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);
		return sendRedirect(event, "/login?error=apple_oauth_failed");
	}

	setCookie(event, APPLE_SIGNIN_COOKIE, signinToken, {
		...APPLE_SIGNIN_COOKIE_OPTIONS,
		maxAge: APPLE_SIGNIN_MAX_AGE_SECONDS,
	});
	stashOAuthSignupTimezone(event, "apple");

	return sendRedirect(event, "/api/auth/appleweb");
});
