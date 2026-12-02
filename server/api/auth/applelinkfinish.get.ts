import {
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_COOKIE_OPTIONS,
	getAppleSigningSecret,
} from "~~/server/utils/appleLinkCookies";

const EXPIRED = "Apple link attempt expired, please try again";

// Finishes linking Sign in with Apple from the web settings page (SEC2-1).
// Apple's callback (/api/auth/appleweb) is a cross-site form_post with no
// session cookie, so it only verifies the Apple identity and redirects here
// with it in a two-minute SameSite=Lax cookie. This request is a top-level
// GET in the same browser, so the session cookie is present: the link is made
// only when the account signed in now is the one that started the link.
// Anything else — signed out, or another account signed in since — refuses,
// and never signs anyone in. Session-only, so like `applelink` it applies the
// suspension gate itself, as a redirect: the browser is mid-flow, and every
// other failure here answers the same way.
export default defineEventHandler(async (event) => {
	const pendingToken = getCookie(event, APPLE_LINK_PENDING_COOKIE);
	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);

	const session = await requireUserSession(event).catch(() => null);
	if (session == null) {
		return sendRedirect(event, `/login?error=${encodeURIComponent(EXPIRED)}`);
	}

	const appleAuthService = resolve(event, "appleAuthService");
	const pending = pendingToken
		? await appleAuthService.verifyPendingLinkToken(pendingToken, getAppleSigningSecret(event))
		: null;
	if (pending == null || pending.UserId !== session.user.id) {
		return sendRedirect(event, `/settings?autherror=${encodeURIComponent(EXPIRED)}`);
	}

	const userService = resolve(event, "userService");
	if (await userService.getActiveSuspension(pending.UserId) !== null) {
		return sendRedirect(event, "/settings?autherror=This account is suspended");
	}

	const linkOutcome = await userService.tryLinkAppleAccount(pending.UserId, pending.Identity);
	if (linkOutcome === "conflict") {
		return sendRedirect(event, "/settings?autherror=This sign-in method cannot be linked");
	}

	return sendRedirect(event, "/settings");
});
