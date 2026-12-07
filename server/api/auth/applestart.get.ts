import { randomBytes } from "node:crypto";
import {
	APPLE_FLOW_COOKIE,
	APPLE_FLOW_COOKIE_OPTIONS,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_COOKIE_OPTIONS,
	APPLE_SIGNIN_MAX_AGE_SECONDS,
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
	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);

	const appleConfig = isAppleWebOAuthConfigured() ? resolveAppleWebConfig(event) : null;
	if (appleConfig == null) {
		deleteCookie(event, APPLE_FLOW_COOKIE, APPLE_FLOW_COOKIE_OPTIONS);
		return sendRedirect(event, "/login?error=apple_oauth_failed");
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
		deleteCookie(event, APPLE_FLOW_COOKIE, APPLE_FLOW_COOKIE_OPTIONS);
		return sendRedirect(event, "/login?error=apple_oauth_failed");
	}

	setCookie(event, APPLE_FLOW_COOKIE, flowToken, {
		...APPLE_FLOW_COOKIE_OPTIONS,
		maxAge: APPLE_SIGNIN_MAX_AGE_SECONDS,
	});

	return sendRedirect(event, buildAppleAuthorizationUrl(appleConfig, state));
});
