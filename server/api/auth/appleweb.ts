import type { H3Event } from "h3";
import type {
	AppleWebFlow,
	AppleWebTokenPayload,
} from "~~/app/utils/server/services/interfaces/IAppleAuthService";
import { logServerError } from "~~/shared/server/errorLog";
import { normalizeEmail } from "~~/shared/utils/email";
import { withServerBaseUrl } from "~~/server/utils/appBaseUrl";
import {
	APPLE_FLOW_COOKIE,
	APPLE_LINK_FINISH_PATH,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_MAX_AGE_SECONDS,
	appleFlowCookieOptions,
	appleLinkPendingCookieOptions,
	getAppleSigningSecret,
	resolveAppleWebConfig,
} from "~~/server/utils/appleLinkCookies";

// Web Sign in with Apple callback (`POST /api/auth/appleweb`).
// Both start routes (`/api/auth/applestart` and `/api/auth/applelink`) mint a
// single short-lived signed `apple_oauth_flow` cookie holding the random OAuth
// `state`, intent (`signin` + optional timezone, or `link` + userId + session
// binding key) and redirect directly to Apple.
//
// Only the newest attempt in a browser can finish: a new start replaces
// `apple_oauth_flow`, and an older callback whose `state` does not match fails
// cleanly without clearing the newer cookie. On a matching `state`, the handler
// clears `apple_oauth_flow`, intercepts cancellations/errors cleanly, exchanges
// `code` directly with Apple, verifies `id_token` against Apple's JWKS, and
// either signs the user in (for `signin` intent) or hands off via a two-minute
// SameSite=Lax `apple_link_pending` cookie to `/api/auth/applelinkfinish?state=...`
// (for `link` intent).

function asFormObject(raw: unknown): Record<string, unknown> | null {
	return typeof raw === "object" && raw !== null && !Array.isArray(raw)
		? (raw as Record<string, unknown>)
		: null;
}

export const appleOAuthHandlers = {
	async onSuccess(
		event: H3Event,
		{ flow, user, payload, clientId }: {
			flow: AppleWebFlow;
			user?: unknown;
			payload: AppleWebTokenPayload;
			clientId: string;
		},
	) {
		// payload holds the verified id_token claims; `user` is Apple's
		// first-authorization-only form field with the chosen name.
		if (typeof payload.sub !== "string" || payload.sub.length === 0) {
			return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_oauth_failed"));
		}

		// nuxt-auth-utils / Apple may encode these claims as booleans or "true"/"false".
		const truthyClaim = (value: unknown) => value === true || value === "true";
		const normalizedEmail = typeof payload.email === "string" ? normalizeEmail(payload.email) : "";
		const identity = {
			AppleUserId: payload.sub,
			Email: normalizedEmail.length > 0 ? normalizedEmail : null,
			EmailVerified: truthyClaim(payload.email_verified),
			IsPrivateEmail: truthyClaim(payload.is_private_email),
		};

		const userService = resolve(event, "userService");
		const appleAuthService = resolve(event, "appleAuthService");
		const appleTokenService = resolve(event, "appleTokenService");
		const signingSecret = getAppleSigningSecret(event);
		// Kept so that deleting the account can revoke it.
		const appleToken = appleTokenService.sealToken(clientId, payload.refreshToken);

		// Link flow: never links directly on Apple's cross-site form_post (where
		// the SameSite=Lax session cookie is absent). Rechecks suspension by id
		// and hands the verified identity + attempt state + initiating session
		// binding to the same-site finish route.
		if (flow.Intent === "link") {
			if (await userService.getActiveSuspension(flow.UserId) !== null) {
				return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=account_suspended"));
			}

			const pendingToken = await appleAuthService.createPendingLinkToken(
				flow.UserId,
				identity,
				flow.State,
				flow.SessionKey,
				signingSecret,
				appleToken,
			);
			if (pendingToken == null) {
				return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=apple_link_expired"));
			}
			setCookie(event, APPLE_LINK_PENDING_COOKIE, pendingToken, {
				...appleLinkPendingCookieOptions(event),
				maxAge: APPLE_LINK_PENDING_MAX_AGE_SECONDS,
			});

			return sendRedirect(event, withServerBaseUrl(event, `${APPLE_LINK_FINISH_PATH}?state=${encodeURIComponent(flow.State)}`));
		}

		// Sign-in / sign-up: reached only with verified `signin` intent.
		let fullName: string | undefined;
		try {
			const parsedUser = typeof user === "string" ? JSON.parse(user) : user;
			const name = parsedUser?.name;
			const joined = [name?.firstName, name?.lastName].filter(Boolean).join(" ");
			fullName = joined.length > 0 ? joined : undefined;
		} catch {
			fullName = undefined;
		}

		const loginOutcome = await userService.findOrCreateAppleUser(
			identity,
			fullName,
			flow.Timezone ?? undefined,
			signupsEnabledByConfig(),
		);

		if (loginOutcome.Status === "signups_disabled") {
			return sendRedirect(event, withServerBaseUrl(event, "/login?error=signups_disabled"));
		}

		if (loginOutcome.Status === "email_missing") {
			return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_email_missing"));
		}

		if (loginOutcome.Status === "identity_conflict") {
			return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_oauth_failed"));
		}

		if (loginOutcome.Status === "unverified_account") {
			return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_unverified_account"));
		}

		await appleTokenService.saveToken(loginOutcome.UserId, identity.AppleUserId, appleToken);

		// Replaced, not merged into a session the browser still has (login.post.ts).
		await replaceUserSession(
			event,
			{
				user: {
					id: loginOutcome.UserId,
					username: loginOutcome.Username,
					email: loginOutcome.Email,
					emailVerified: loginOutcome.EmailVerified,
				},
				secure: {
					userId: loginOutcome.UserId,
				},
				loggedInAt: new Date(),
				// Only sign-in writes this (`authorizeRequestDetailed`); nothing else may refresh it.
				signedInAt: Date.now(),
				// The account's session version now; a password reset or change raises it and ends this session (#287).
				sessionVersion: loginOutcome.SessionVersion,
				// The lifetime below, so a later rewrite of the cookie can keep it.
				sessionMaxAge: 60 * 60 * 24 * 100,
				loggedIn: true,
			},
			{
				maxAge: 60 * 60 * 24 * 100,
			},
		);

		return sendRedirect(event, withServerBaseUrl(event, "/dashboard"));
	},

	async onError(event: H3Event, error: unknown) {
		deleteCookie(event, APPLE_FLOW_COOKIE, appleFlowCookieOptions(event));
		logServerError("Apple OAuth failed", error, event);
		return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_oauth_failed"));
	},
};

export default defineEventHandler(async (event) => {
	const method = (event.method ?? "GET").toUpperCase();
	if (method !== "POST") {
		return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_oauth_failed"));
	}

	// Reject unsupported content types before inspecting the body (H3's
	// readBody returns a string for text/plain) and without clearing the
	// active attempt's cookie.
	const contentType = getRequestHeader(event, "content-type") ?? "";
	if (contentType !== "application/x-www-form-urlencoded") {
		return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_oauth_failed"));
	}

	const body = asFormObject(await readBody(event).catch(() => null));
	const submittedState = typeof body?.state === "string" ? body.state : "";
	const flowToken = getCookie(event, APPLE_FLOW_COOKIE);

	if (!flowToken || submittedState.length === 0) {
		return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_oauth_failed"));
	}

	const appleAuthService = resolve(event, "appleAuthService");
	const signingSecret = getAppleSigningSecret(event);
	const flow = await appleAuthService.verifyFlowToken(flowToken, submittedState, signingSecret);

	// Stale or foreign callback (from an older attempt replaced by a newer
	// start, or an expired/tampered cookie): refuse without deleting the
	// current cookie so a newer attempt stays intact.
	if (flow == null) {
		return sendRedirect(event, withServerBaseUrl(event, "/login?error=apple_oauth_failed"));
	}

	// Consume the flow cookie now that this callback owns the matching state.
	deleteCookie(event, APPLE_FLOW_COOKIE, appleFlowCookieOptions(event));

	const hasCode = typeof body?.code === "string" && body.code.length > 0;
	const hasError = body != null && Object.prototype.hasOwnProperty.call(body, "error") && Boolean(body.error);
	if (hasError || !hasCode) {
		return sendRedirect(
			event,
			withServerBaseUrl(event, flow.Intent === "link" ? "/settings?autherror=apple_link_cancelled" : "/login?error=apple_oauth_failed"),
		);
	}

	const appleConfig = isAppleWebOAuthConfigured() ? resolveAppleWebConfig(event) : null;
	if (appleConfig == null) {
		return sendRedirect(
			event,
			withServerBaseUrl(event, flow.Intent === "link" ? "/settings?autherror=apple_not_configured" : "/login?error=apple_oauth_failed"),
		);
	}

	try {
		const payload = await appleAuthService.exchangeWebAuthorizationCode(body!.code as string, appleConfig);
		return await appleOAuthHandlers.onSuccess(event, { flow, user: body?.user, payload, clientId: appleConfig.clientId });
	} catch (error) {
		return await appleOAuthHandlers.onError(event, error);
	}
});
