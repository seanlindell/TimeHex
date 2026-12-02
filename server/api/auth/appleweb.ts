import { logServerError } from "~~/shared/server/errorLog";
import { takeOAuthSignupTimezone } from "~~/server/utils/oauthSignupTimezone";

// Web Sign in with Apple. No method suffix on this file because the same URL
// serves two requests: the initial same-site GET (binds the caller's link or
// sign-in intent cookie to the freshly generated OAuth `state` and redirects
// to Apple) and Apple's cross-site form_post callback (a POST with the
// authorization code).
//
// Provider error/cancellation POSTs (which carry `error` and no `code`),
// unsupported content types, and stale callbacks from older attempts are all
// handled before handing the event to `defineOAuthAppleEventHandler`:
// - the pinned nuxt-auth-utils 0.5.34 Apple adapter treats any POST without
//   `code` as a fresh authorization start and would restart OAuth while
//   leaving `apple_link` live;
// - the adapter deletes `nuxt-auth-state` before checking `state`, so a stale
//   callback from an earlier attempt would otherwise clobber a newer attempt's
//   cookies.
//
// On a valid callback matching the active OAuth `state` and bound intent,
// `defineOAuthAppleEventHandler` exchanges `code`, verifies `id_token` against
// Apple's JWKS, and calls `onSuccess`. Entering the sign-in path requires
// positive, state-bound `apple_signin` intent, so an expired or missing
// `apple_link` cookie can never fall through into signing in or creating an
// account.
import { randomBytes } from "node:crypto";
import type { H3Event } from "h3";
import {
	APPLE_LINK_COOKIE,
	APPLE_LINK_COOKIE_OPTIONS,
	APPLE_LINK_FINISH_PATH,
	APPLE_LINK_MAX_AGE_SECONDS,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_COOKIE_OPTIONS,
	APPLE_LINK_PENDING_MAX_AGE_SECONDS,
	APPLE_SIGNIN_COOKIE,
	APPLE_SIGNIN_COOKIE_OPTIONS,
	APPLE_SIGNIN_MAX_AGE_SECONDS,
	NUXT_AUTH_STATE_COOKIE,
	NUXT_AUTH_STATE_COOKIE_OPTIONS,
	NUXT_AUTH_STATE_MAX_AGE_SECONDS,
	getAppleSigningSecret,
} from "~~/server/utils/appleLinkCookies";

const APPLE_AUTHORIZATION_URL = "https://appleid.apple.com/auth/authorize";

function clearAppleFlowCookies(event: H3Event) {
	takeOAuthSignupTimezone(event, "apple");
	deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
	deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);
	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);
	deleteCookie(event, NUXT_AUTH_STATE_COOKIE, NUXT_AUTH_STATE_COOKIE_OPTIONS);
}

function asFormObject(raw: unknown): Record<string, unknown> | null {
	return typeof raw === "object" && raw !== null && !Array.isArray(raw)
		? (raw as Record<string, unknown>)
		: null;
}

export const appleOAuthHandlers = {
	async onSuccess(
		event: H3Event,
		{ user, payload }: {
			user?: unknown;
			payload: {
				sub?: unknown;
				email?: unknown;
				email_verified?: unknown;
				is_private_email?: unknown;
			};
		},
	) {
		const timezone = takeOAuthSignupTimezone(event, "apple");
		// Read and immediately clear both intent cookies before anything can
		// return early, so an abandoned attempt cannot fire on a later ceremony
		// in this browser (SEC2-1).
		const linkToken = getCookie(event, APPLE_LINK_COOKIE);
		const signinToken = getCookie(event, APPLE_SIGNIN_COOKIE);
		deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
		deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);

		const body = asFormObject(await readBody(event).catch(() => null));
		const callbackState = typeof body?.state === "string" ? body.state : "";
		// payload holds the verified id_token claims; `user` is Apple's
		// first-authorization-only form field with the chosen name.
		if (typeof payload.sub !== "string" || payload.sub.length === 0) {
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		// nuxt-auth-utils types these claims as booleans, but Apple sends
		// booleans or the strings "true"/"false" depending on the flow.
		const truthyClaim = (value: unknown) => value === true || value === "true";
		const identity = {
			AppleUserId: payload.sub,
			Email: typeof payload.email === "string" ? payload.email : null,
			EmailVerified: truthyClaim(payload.email_verified),
			IsPrivateEmail: truthyClaim(payload.is_private_email),
		};

		const userService = resolve(event, "userService");
		const appleAuthService = resolve(event, "appleAuthService");
		const signingSecret = getAppleSigningSecret(event);

		// Link flow: /api/auth/applelink + GET /api/auth/appleweb stashed a
		// short-lived SameSite=None cookie carrying the user id bound to the
		// verified OAuth `state`. A link attempt stays on the link path and
		// never signs anyone in.
		if (linkToken) {
			if (signinToken) {
				return sendRedirect(event, "/settings?autherror=Apple link attempt expired, please try again");
			}

			const linkUserId = callbackState.length > 0
				? await appleAuthService.verifyLinkToken(linkToken, callbackState, signingSecret)
				: null;
			if (linkUserId == null) {
				return sendRedirect(event, "/settings?autherror=Apple link attempt expired, please try again");
			}

			// /api/auth/applelink gated this when the flow began, but the link
			// token is good for five minutes and a suspension can land inside
			// that window. Unlike Google's callback there is no
			// `authorizeRequest` here to catch it — Apple's form_post is
			// cross-site, so the session cookie isn't sent — so recheck by id.
			if (await userService.getActiveSuspension(linkUserId) !== null) {
				return sendRedirect(event, "/settings?autherror=This account is suspended");
			}

			// Not linked here: this request carries no session, so nothing
			// says the browser is still signed in to the account that started
			// the link (it may have signed out, and another person signed in,
			// since). The verified identity goes to the same-site finish step,
			// which links only for that account's live session.
			const pendingToken = await appleAuthService.createPendingLinkToken(
				linkUserId,
				identity,
				signingSecret,
			);
			if (pendingToken == null) {
				return sendRedirect(event, "/settings?autherror=Apple link attempt expired, please try again");
			}
			setCookie(event, APPLE_LINK_PENDING_COOKIE, pendingToken, {
				...APPLE_LINK_PENDING_COOKIE_OPTIONS,
				maxAge: APPLE_LINK_PENDING_MAX_AGE_SECONDS,
			});

			return sendRedirect(event, APPLE_LINK_FINISH_PATH);
		}

		// Sign-in / sign-up requires positive, state-bound sign-in intent from
		// /api/auth/applestart -> GET /api/auth/appleweb. Without it (for
		// example when a 5-minute `apple_link` cookie expired while the
		// 10-minute `nuxt-auth-state` cookie was still live), refuse instead
		// of replacing the session or creating a new account.
		const validSigninIntent = signinToken && callbackState.length > 0
			? await appleAuthService.verifySigninToken(signinToken, callbackState, signingSecret)
			: false;
		if (!validSigninIntent) {
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		// Login or signup. Apple sends the name only on first authorization, as
		// a JSON string in the `user` form field.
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
			timezone,
			signupsEnabledByConfig(),
		);

		if (loginOutcome.Status === "signups_disabled") {
			return sendRedirect(event, "/login?error=Not accepting signups right now.");
		}

		if (loginOutcome.Status === "email_missing") {
			return sendRedirect(event, "/login?error=Apple did not provide an email for this account");
		}

		if (loginOutcome.Status === "identity_conflict") {
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		if (loginOutcome.Status === "unverified_account") {
			return sendRedirect(event, `/login?error=${encodeURIComponent(unverifiedAccountMessage("Apple", true))}`);
		}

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
				// The lifetime below, so a later rewrite of the cookie can keep it.
				sessionMaxAge: 60 * 60 * 24 * 100,
				loggedIn: true,
			},
			{
				maxAge: 60 * 60 * 24 * 100,
			},
		);

		return sendRedirect(event, "/dashboard");
	},

	async onError(event: H3Event, error: unknown) {
		// A failed or cancelled ceremony ends the active attempt too.
		clearAppleFlowCookies(event);
		logServerError("Apple OAuth failed", error, event);
		return sendRedirect(event, "/login?error=apple_oauth_failed");
	},
};

const oauthAppleHandler = defineOAuthAppleEventHandler(appleOAuthHandlers);

export default defineEventHandler(async (event) => {
	const method = (event.method ?? "GET").toUpperCase();
	const linkToken = getCookie(event, APPLE_LINK_COOKIE);
	const signinToken = getCookie(event, APPLE_SIGNIN_COOKIE);

	if (method === "POST") {
		// Reject unsupported content types before inspecting the body (H3's
		// readBody returns a string for text/plain) and without clearing any
		// active attempt's cookies.
		const contentType = getRequestHeader(event, "content-type") ?? "";
		if (contentType !== "application/x-www-form-urlencoded") {
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		const body = asFormObject(await readBody(event).catch(() => null));
		const submittedState = typeof body?.state === "string" ? body.state : "";
		const storedState = getCookie(event, NUXT_AUTH_STATE_COOKIE);
		const matchesActiveState = typeof storedState === "string"
			&& storedState.length > 0
			&& submittedState === storedState;

		// A stale or foreign callback (from an earlier tab/attempt) must not
		// clear the newer active attempt's cookies or reach the adapter (which
		// deletes `nuxt-auth-state` before validating `state`).
		if (!matchesActiveState) {
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		// Require exactly one intent cookie before deciding whether this
		// callback owns the current attempt. If neither cookie is present
		// (e.g. a 5-minute `apple_link` expired while the 10-minute
		// `nuxt-auth-state` lived on), there is no newer intent to protect.
		if (!linkToken && !signinToken) {
			clearAppleFlowCookies(event);
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}
		if (linkToken && signinToken) {
			clearAppleFlowCookies(event);
			return sendRedirect(event, "/settings?autherror=Apple link attempt expired, please try again");
		}

		// Verify that the signed intent belongs to `submittedState` BEFORE
		// clearing any attempt cookies (even on cancellation/error), so a
		// stale callback arriving while a fresh unbound intent is in flight
		// before its redirect GET can never erase the new attempt.
		const appleAuthService = resolve(event, "appleAuthService");
		const signingSecret = getAppleSigningSecret(event);
		if (linkToken) {
			const linkUserId = await appleAuthService.verifyLinkToken(linkToken, submittedState, signingSecret);
			if (linkUserId == null) {
				return sendRedirect(event, "/login?error=apple_oauth_failed");
			}
		} else {
			const validSignin = await appleAuthService.verifySigninToken(signinToken!, submittedState, signingSecret);
			if (!validSignin) {
				return sendRedirect(event, "/login?error=apple_oauth_failed");
			}
		}

		// Handle cancellations / provider errors / missing authorization code
		// for this active attempt before nuxt-auth-utils' Apple adapter, which
		// treats any POST without `code` as a fresh OAuth start.
		const hasCode = typeof body?.code === "string" && body.code.length > 0;
		const hasError = body != null && Object.prototype.hasOwnProperty.call(body, "error") && Boolean(body.error);
		if (hasError || !hasCode) {
			clearAppleFlowCookies(event);
			return sendRedirect(
				event,
				linkToken ? "/settings?autherror=Apple link attempt cancelled" : "/login?error=apple_oauth_failed",
			);
		}

		return await oauthAppleHandler(event);
	}

	// GET /api/auth/appleweb: verify the caller came from /api/auth/applelink
	// or /api/auth/applestart, generate the OAuth `state`, bind the intent
	// cookie cryptographically to that `state`, and redirect to Apple.
	if (!isAppleWebOAuthConfigured()) {
		clearAppleFlowCookies(event);
		return sendRedirect(
			event,
			linkToken ? "/settings?autherror=Apple sign-in is not configured" : "/login?error=apple_oauth_failed",
		);
	}

	if ((!linkToken && !signinToken) || (linkToken && signinToken)) {
		clearAppleFlowCookies(event);
		return sendRedirect(
			event,
			linkToken ? "/settings?autherror=Apple link attempt expired, please try again" : "/login?error=apple_oauth_failed",
		);
	}

	const appleConfig = useRuntimeConfig(event).oauth?.apple as
		| {
			teamId?: string;
			keyId?: string;
			privateKey?: string;
			clientId?: string;
			redirectURL?: string;
			authorizationURL?: string;
			scope?: string | string[];
		}
		| undefined;
	if (!appleConfig?.teamId || !appleConfig.keyId || !appleConfig.privateKey || !appleConfig.clientId) {
		clearAppleFlowCookies(event);
		return sendRedirect(
			event,
			linkToken ? "/settings?autherror=Apple sign-in is not configured" : "/login?error=apple_oauth_failed",
		);
	}

	const appleAuthService = resolve(event, "appleAuthService");
	const signingSecret = getAppleSigningSecret(event);
	const state = randomBytes(32).toString("base64url");

	if (linkToken) {
		const linkUserId = await appleAuthService.verifyLinkToken(linkToken, undefined, signingSecret);
		if (linkUserId == null) {
			clearAppleFlowCookies(event);
			return sendRedirect(event, "/settings?autherror=Apple link attempt expired, please try again");
		}

		const boundLinkToken = await appleAuthService.createLinkToken(
			linkUserId,
			APPLE_LINK_MAX_AGE_SECONDS,
			state,
			signingSecret,
		);
		if (boundLinkToken == null) {
			clearAppleFlowCookies(event);
			return sendRedirect(event, "/settings?autherror=Apple sign-in is not configured");
		}

		deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);
		setCookie(event, APPLE_LINK_COOKIE, boundLinkToken, {
			...APPLE_LINK_COOKIE_OPTIONS,
			maxAge: APPLE_LINK_MAX_AGE_SECONDS,
		});
	} else {
		const validSignin = await appleAuthService.verifySigninToken(signinToken!, undefined, signingSecret);
		if (!validSignin) {
			clearAppleFlowCookies(event);
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		const boundSigninToken = await appleAuthService.createSigninToken(
			state,
			APPLE_SIGNIN_MAX_AGE_SECONDS,
			signingSecret,
		);
		if (boundSigninToken == null) {
			clearAppleFlowCookies(event);
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
		setCookie(event, APPLE_SIGNIN_COOKIE, boundSigninToken, {
			...APPLE_SIGNIN_COOKIE_OPTIONS,
			maxAge: APPLE_SIGNIN_MAX_AGE_SECONDS,
		});
	}

	setCookie(event, NUXT_AUTH_STATE_COOKIE, state, {
		...NUXT_AUTH_STATE_COOKIE_OPTIONS,
		maxAge: NUXT_AUTH_STATE_MAX_AGE_SECONDS,
	});

	const requestURL = getRequestURL(event);
	const redirectURL = appleConfig.redirectURL || `${requestURL.protocol}//${requestURL.host}${requestURL.pathname}`;
	const scope = Array.isArray(appleConfig.scope)
		? appleConfig.scope.join(" ")
		: appleConfig.scope || "name email";

	const authorizationURL = new URL(appleConfig.authorizationURL || APPLE_AUTHORIZATION_URL);
	authorizationURL.searchParams.set("response_type", "code");
	authorizationURL.searchParams.set("response_mode", "form_post");
	authorizationURL.searchParams.set("client_id", appleConfig.clientId);
	authorizationURL.searchParams.set("redirect_uri", redirectURL);
	authorizationURL.searchParams.set("scope", scope);
	authorizationURL.searchParams.set("state", state);

	return sendRedirect(event, authorizationURL.toString());
});
