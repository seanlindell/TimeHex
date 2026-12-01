import {
	APPLE_LINK_COOKIE,
	APPLE_LINK_COOKIE_OPTIONS,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_COOKIE_OPTIONS,
} from "~~/server/utils/appleLinkCookies";
import { stashOAuthSignupTimezone } from "~~/server/utils/oauthSignupTimezone";

// Starts a web Sign in with Apple login/signup flow (mirrors googlestart.get.ts).
// Clears any abandoned link cookies first so an earlier Settings link click can
// never hijack a fresh sign-in ceremony in this browser (SEC2-1), and stashes
// the browser's signup timezone.
export default defineEventHandler((event) => {
	deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);

	if (!isAppleWebOAuthConfigured()) {
		return sendRedirect(event, "/login?error=apple_oauth_failed");
	}

	stashOAuthSignupTimezone(event, "apple");
	return sendRedirect(event, "/api/auth/appleweb");
});
