import { getSessionStanding, sessionVersionOf } from "~/utils/authorizeRequest";
import { withServerBaseUrl } from "~~/server/utils/appBaseUrl";
import {
	APPLE_LINK_PENDING_COOKIE,
	appleLinkPendingCookieOptions,
	getAppleSigningSecret,
	getSessionBindingKey,
} from "~~/server/utils/appleLinkCookies";

const EXPIRED_ERROR_CODE = "apple_link_expired";

// Finishes linking Sign in with Apple from the web settings page (SEC2-1).
// Apple's callback (/api/auth/appleweb) is a cross-site form_post with no
// session cookie, so it only verifies the Apple identity and redirects here
// (`?state=...`) with it in a two-minute SameSite=Lax cookie. This request is
// a top-level GET in the same browser, so the session cookie is present: the
// link is made only when the query `state` matches the pending token AND the
// live browser session is still the same account and same sign-in session that
// started the link. Anything else — mismatched attempt, signed out, re-signed
// in after sign-out, or another account signed in — refuses and never signs
// anyone in. Session-only, so like `applelink` it applies the suspension gate
// itself, as a redirect.
export default defineEventHandler(async (event) => {
	const pendingToken = getCookie(event, APPLE_LINK_PENDING_COOKIE);
	const rawState = getQuery(event).state;
	const queryState = typeof rawState === "string" ? rawState : "";

	const appleAuthService = resolve(event, "appleAuthService");
	const pending = pendingToken
		? await appleAuthService.verifyPendingLinkToken(pendingToken, getAppleSigningSecret(event))
		: null;

	// If another attempt owns the pending cookie, refuse without deleting it so
	// that attempt can still finish cleanly with its own identity.
	if (pending != null && queryState !== pending.State) {
		return sendRedirect(event, withServerBaseUrl(event, `/settings?autherror=${EXPIRED_ERROR_CODE}`));
	}

	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, appleLinkPendingCookieOptions(event));

	const session = await requireUserSession(event).catch(() => null);
	if (session == null) {
		return sendRedirect(event, withServerBaseUrl(event, `/login?error=${EXPIRED_ERROR_CODE}`));
	}

	if (
		pending == null
		|| pending.UserId !== session.user.id
		|| pending.SessionKey !== getSessionBindingKey(session)
	) {
		return sendRedirect(event, withServerBaseUrl(event, `/settings?autherror=${EXPIRED_ERROR_CODE}`));
	}

	// The session must still be one the account accepts (not ended by a
	// password reset or change, #287) and the account not suspended.
	const standing = await getSessionStanding(event, session);
	if (!standing.Current) {
		await clearUserSession(event);
		return sendRedirect(event, withServerBaseUrl(event, `/login?error=${EXPIRED_ERROR_CODE}`));
	}
	if (standing.SuspendedUntil !== null) {
		return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=account_suspended"));
	}

	const userService = resolve(event, "userService");

	const linkOutcome = await userService.tryLinkAppleAccount(pending.UserId, pending.Identity, sessionVersionOf(session));
	if (linkOutcome === "conflict") {
		return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=link_conflict"));
	}

	await resolve(event, "appleTokenService").saveToken(pending.UserId, pending.Identity.AppleUserId, pending.AppleToken);

	return sendRedirect(event, withServerBaseUrl(event, "/settings"));
});
