import { randomBytes } from "node:crypto";
import { withServerBaseUrl } from "~~/server/utils/appBaseUrl";
import {
	APPLE_FLOW_COOKIE,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_SIGNIN_MAX_AGE_SECONDS,
	appleFlowCookieOptions,
	appleLinkPendingCookieOptions,
	buildAppleAuthorizationUrl,
	extractValidSignupTimezone,
	getAppleSigningSecret,
	resolveAppleWebConfig,
} from "~~/server/utils/appleLinkCookies";

// Starts a web Sign in with Apple login/signup flow (mirrors googlestart.get.ts).
// Issues one short-lived signed `apple_oauth_flow` cookie containing the random
// OAuth `state`, positive `signin` intent, and optional signup timezone, then
// redirects straight to Apple. A new start replaces any previous attempt cookie.
export default defineEventHandler(async (event) => {
	const flowCookieOptions = appleFlowCookieOptions(event);
	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, appleLinkPendingCookieOptions(event));

	const appleConfig = isAppleWebOAuthConfigured() ? resolveAppleWebConfig(event) : null;
	if (appleConfig == null) {
		deleteCookie(event, APPLE_FLOW_COOKIE, flowCookieOptions);
		return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_oauth_failed"));
	}

	const state = randomBytes(32).toString("base64url");
	const timezone = extractValidSignupTimezone(event);
	const appleAuthService = resolve(event, "appleAuthService");
	const flowToken = await appleAuthService.createFlowToken(
		{ Intent: "signin", State: state, Timezone: timezone },
		APPLE_SIGNIN_MAX_AGE_SECONDS,
		getAppleSigningSecret(event),
	);
	if (flowToken == null) {
		deleteCookie(event, APPLE_FLOW_COOKIE, flowCookieOptions);
		return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_oauth_failed"));
	}

	setCookie(event, APPLE_FLOW_COOKIE, flowToken, {
		...flowCookieOptions,
		maxAge: APPLE_SIGNIN_MAX_AGE_SECONDS,
	});

	return sendRedirect(event, buildAppleAuthorizationUrl(appleConfig, state));
});
