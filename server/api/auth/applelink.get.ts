import { assertAccountNotSuspended } from "~/utils/authorizeRequest";
import {
	APPLE_LINK_COOKIE,
	APPLE_LINK_COOKIE_OPTIONS,
	APPLE_LINK_MAX_AGE_SECONDS,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_COOKIE_OPTIONS,
	APPLE_SIGNIN_COOKIE,
	APPLE_SIGNIN_COOKIE_OPTIONS,
	NUXT_AUTH_STATE_COOKIE,
	NUXT_AUTH_STATE_COOKIE_OPTIONS,
	getAppleSigningSecret,
} from "~~/server/utils/appleLinkCookies";

// Starts linking Sign in with Apple to the logged-in account from the web
// settings page. Apple's callback is a cross-site form_post, on which the
// SameSite=Lax session cookie is not sent — so this endpoint (reached
// same-site, where the session IS available) stashes a short-lived signed
// token in a SameSite=None cookie that survives the callback, then hands off
// to the normal /api/auth/appleweb flow. The callback does not link on its
// own: it hands off to /api/auth/applelinkfinish, which links only for the
// account still signed in (see `server/utils/appleLinkCookies.ts`).
// Session-only, so like `user/newApiKey` it bypasses `authorizeRequest` and
// applies the suspension gate itself.
export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);
	await assertAccountNotSuspended(event, user.id);

	// No SameSite=None cookie for a flow this instance cannot complete.
	if (!isAppleWebOAuthConfigured()) {
		return sendRedirect(event, "/settings?autherror=Apple sign-in is not configured");
	}

	const appleAuthService = resolve(event, "appleAuthService");
	const linkToken = await appleAuthService.createLinkToken(
		user.id,
		APPLE_LINK_MAX_AGE_SECONDS,
		undefined,
		getAppleSigningSecret(event),
	);

	if (linkToken == null) {
		return sendRedirect(event, "/settings?autherror=Apple sign-in is not configured");
	}

	deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);
	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);
	deleteCookie(event, NUXT_AUTH_STATE_COOKIE, NUXT_AUTH_STATE_COOKIE_OPTIONS);
	setCookie(event, APPLE_LINK_COOKIE, linkToken, {
		...APPLE_LINK_COOKIE_OPTIONS,
		maxAge: APPLE_LINK_MAX_AGE_SECONDS,
	});

	return sendRedirect(event, "/api/auth/appleweb");
});
