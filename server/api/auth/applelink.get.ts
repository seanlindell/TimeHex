import { randomBytes } from "node:crypto";
import { assertAccountActive } from "~/utils/authorizeRequest";
import { withServerBaseUrl } from "~~/server/utils/appBaseUrl";
import {
	APPLE_FLOW_COOKIE,
	APPLE_LINK_MAX_AGE_SECONDS,
	APPLE_LINK_PENDING_COOKIE,
	appleFlowCookieOptions,
	appleLinkPendingCookieOptions,
	buildAppleAuthorizationUrl,
	getAppleSigningSecret,
	getSessionBindingKey,
	resolveAppleWebConfig,
} from "~~/server/utils/appleLinkCookies";

// Starts linking Sign in with Apple to the logged-in account from the web
// settings page. Issues one short-lived signed `apple_oauth_flow` cookie
// containing the random OAuth `state`, `link` intent, account id, and
// initiating sign-in session binding, then redirects straight to Apple.
// Apple's callback does not link on its own: it hands off via a 2-minute
// SameSite=Lax cookie to `/api/auth/applelinkfinish`, which links only for the
// same live browser session (see `server/utils/appleLinkCookies.ts`).
// Session-only, so like `user/newApiKey` it bypasses `authorizeRequest` and
// applies the suspension gate itself.
export default defineEventHandler(async (event) => {
	const session = await requireUserSession(event);
	await assertAccountActive(event, session);

	// No SameSite=None cookie for a flow this instance cannot complete.
	const appleConfig = isAppleWebOAuthConfigured() ? resolveAppleWebConfig(event) : null;
	if (appleConfig == null) {
		return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=apple_not_configured"));
	}

	const state = randomBytes(32).toString("base64url");
	const appleAuthService = resolve(event, "appleAuthService");
	const flowToken = await appleAuthService.createFlowToken(
		{
			Intent: "link",
			State: state,
			UserId: session.user.id,
			SessionKey: getSessionBindingKey(session),
		},
		APPLE_LINK_MAX_AGE_SECONDS,
		getAppleSigningSecret(event),
	);

	if (flowToken == null) {
		return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=apple_not_configured"));
	}

	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, appleLinkPendingCookieOptions(event));
	setCookie(event, APPLE_FLOW_COOKIE, flowToken, {
		...appleFlowCookieOptions(event),
		maxAge: APPLE_LINK_MAX_AGE_SECONDS,
	});

	return sendRedirect(event, buildAppleAuthorizationUrl(appleConfig, state));
});
