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
	APPLE_ATTEMPT_COOKIE_OPTIONS,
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
	NUXT_AUTH_STATE_MAX_AGE_SECONDS,
	appleAttemptCookieNames,
	getAppleSigningSecret,
} from "~~/server/utils/appleLinkCookies";

const APPLE_AUTHORIZATION_URL = "https://appleid.apple.com/auth/authorize";
const RESERVED_AUTHORIZATION_PARAMS = new Set([
	"response_type",
	"response_mode",
	"client_id",
	"redirect_uri",
	"scope",
	"state",
]);

function clearPreStartAppleCookies(event: H3Event) {
	takeOAuthSignupTimezone(event, "apple");
	deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
	deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);
	deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);
}

function clearAttemptAppleCookies(event: H3Event, state: string) {
	const names = appleAttemptCookieNames(state);
	deleteCookie(event, names.state, APPLE_ATTEMPT_COOKIE_OPTIONS);
	deleteCookie(event, names.link, APPLE_ATTEMPT_COOKIE_OPTIONS);
	deleteCookie(event, names.signin, APPLE_ATTEMPT_COOKIE_OPTIONS);
	deleteCookie(event, names.timezone, APPLE_ATTEMPT_COOKIE_OPTIONS);
}

function withSyntheticNuxtAuthState(cookieHeader: string | undefined, state: string): string {
	const parts = (cookieHeader ?? "")
		.split(";")
		.map((part) => part.trim())
		.filter((part) => part.length > 0 && !part.startsWith(`${NUXT_AUTH_STATE_COOKIE}=`));
	parts.push(`${NUXT_AUTH_STATE_COOKIE}=${state}`);
	return parts.join("; ");
}

function stripNuxtAuthStateCookieHeader(event: H3Event) {
	const res = event.node?.res;
	if (!res || typeof res.getHeader !== "function") return;
	const existing = res.getHeader("set-cookie");
	if (existing == null) return;
	const list = Array.isArray(existing) ? existing.map(String) : [String(existing)];
	const filtered = list.filter((header) => !header.startsWith(`${NUXT_AUTH_STATE_COOKIE}=`));
	if (filtered.length === list.length) return;
	if (filtered.length === 0) {
		res.removeHeader("set-cookie");
	} else {
		res.setHeader("set-cookie", filtered.length === 1 ? filtered[0]! : filtered);
	}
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
		// Prevent nuxt-auth-utils' shared `nuxt-auth-state` deletion header
		// from reaching the browser and wiping another tab's active ceremony.
		stripNuxtAuthStateCookieHeader(event);

		const body = asFormObject(await readBody(event).catch(() => null));
		const contextState = typeof event.context?._appleAttemptState === "string"
			? event.context._appleAttemptState
			: "";
		const callbackState = typeof body?.state === "string" && body.state.length > 0
			? body.state
			: contextState;
		if (callbackState.length === 0) {
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		// Read and immediately clear ONLY this attempt's scoped cookies before
		// anything can return early, so neither an abandoned attempt nor a late
		// provider response can affect another attempt in this browser (SEC2-1).
		const attemptCookies = appleAttemptCookieNames(callbackState);
		const linkToken = getCookie(event, attemptCookies.link);
		const signinToken = getCookie(event, attemptCookies.signin);
		const timezone = getCookie(event, attemptCookies.timezone);
		clearAttemptAppleCookies(event, callbackState);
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
		// Prevent nuxt-auth-utils' shared `nuxt-auth-state` deletion header
		// from wiping a newer attempt's cookies, and scope cleanup to the
		// attempt that owns this response when bound to a POST attempt.
		stripNuxtAuthStateCookieHeader(event);
		const attemptState = typeof event.context?._appleAttemptState === "string"
			? event.context._appleAttemptState
			: "";
		if (attemptState.length > 0) {
			clearAttemptAppleCookies(event, attemptState);
		} else {
			clearPreStartAppleCookies(event);
		}
		logServerError("Apple OAuth failed", error, event);
		return sendRedirect(event, "/login?error=apple_oauth_failed");
	},
};

const oauthAppleHandler = defineOAuthAppleEventHandler(appleOAuthHandlers);

export default defineEventHandler(async (event) => {
	const method = (event.method ?? "GET").toUpperCase();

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
		if (submittedState.length === 0) {
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		const attemptCookies = appleAttemptCookieNames(submittedState);
		const storedState = getCookie(event, attemptCookies.state);
		const matchesActiveState = typeof storedState === "string"
			&& storedState.length > 0
			&& submittedState === storedState;

		// A stale or foreign callback (whose per-attempt state cookie is absent
		// or mismatched) must not clear any cookies or reach the adapter.
		if (!matchesActiveState) {
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		const linkToken = getCookie(event, attemptCookies.link);
		const signinToken = getCookie(event, attemptCookies.signin);

		// Require exactly one intent cookie for this attempt. If neither is
		// present (e.g. a 5-minute link cookie expired while the 10-minute
		// state cookie lived on), clear only this attempt's cookies.
		if (!linkToken && !signinToken) {
			clearAttemptAppleCookies(event, submittedState);
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}
		if (linkToken && signinToken) {
			clearAttemptAppleCookies(event, submittedState);
			return sendRedirect(event, "/settings?autherror=Apple link attempt expired, please try again");
		}

		// Verify that the signed intent belongs to `submittedState` before
		// handling cancellations or exchanging the authorization code.
		const appleAuthService = resolve(event, "appleAuthService");
		const signingSecret = getAppleSigningSecret(event);
		if (linkToken) {
			const linkUserId = await appleAuthService.verifyLinkToken(linkToken, submittedState, signingSecret);
			if (linkUserId == null) {
				clearAttemptAppleCookies(event, submittedState);
				return sendRedirect(event, "/login?error=apple_oauth_failed");
			}
		} else {
			const validSignin = await appleAuthService.verifySigninToken(signinToken!, submittedState, signingSecret);
			if (!validSignin) {
				clearAttemptAppleCookies(event, submittedState);
				return sendRedirect(event, "/login?error=apple_oauth_failed");
			}
		}

		// Handle cancellations / provider errors / missing authorization code
		// for this attempt before nuxt-auth-utils' Apple adapter, which treats
		// any POST without `code` as a fresh OAuth start.
		const hasCode = typeof body?.code === "string" && body.code.length > 0;
		const hasError = body != null && Object.prototype.hasOwnProperty.call(body, "error") && Boolean(body.error);
		if (hasError || !hasCode) {
			clearAttemptAppleCookies(event, submittedState);
			return sendRedirect(
				event,
				linkToken ? "/settings?autherror=Apple link attempt cancelled" : "/login?error=apple_oauth_failed",
			);
		}

		// Supply the validated state only in memory so nuxt-auth-utils'
		// internal `handleState` check succeeds without touching the browser's
		// shared `nuxt-auth-state` cookie, and strip its deletion header before
		// the response leaves the server.
		event.context._appleAttemptState = submittedState;
		const reqHeaders = event.node?.req?.headers;
		const hasReqHeaders = reqHeaders != null;
		const originalCookieHeader = reqHeaders?.cookie;
		if (hasReqHeaders) {
			reqHeaders.cookie = withSyntheticNuxtAuthState(originalCookieHeader, submittedState);
		}
		try {
			return await oauthAppleHandler(event);
		} finally {
			stripNuxtAuthStateCookieHeader(event);
			if (hasReqHeaders) {
				if (originalCookieHeader === undefined) {
					delete reqHeaders.cookie;
				} else {
					reqHeaders.cookie = originalCookieHeader;
				}
			}
		}
	}

	// GET /api/auth/appleweb: verify the caller came from /api/auth/applelink
	// or /api/auth/applestart, generate the OAuth `state`, move intent and
	// signup timezone into cookies scoped to this attempt's `state`, and
	// redirect to Apple.
	const linkToken = getCookie(event, APPLE_LINK_COOKIE);
	const signinToken = getCookie(event, APPLE_SIGNIN_COOKIE);

	if (!isAppleWebOAuthConfigured()) {
		clearPreStartAppleCookies(event);
		return sendRedirect(
			event,
			linkToken ? "/settings?autherror=Apple sign-in is not configured" : "/login?error=apple_oauth_failed",
		);
	}

	if ((!linkToken && !signinToken) || (linkToken && signinToken)) {
		clearPreStartAppleCookies(event);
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
			authorizationParams?: Record<string, unknown>;
			scope?: string | string[];
		}
		| undefined;
	if (!appleConfig?.teamId || !appleConfig.keyId || !appleConfig.privateKey || !appleConfig.clientId) {
		clearPreStartAppleCookies(event);
		return sendRedirect(
			event,
			linkToken ? "/settings?autherror=Apple sign-in is not configured" : "/login?error=apple_oauth_failed",
		);
	}

	const appleAuthService = resolve(event, "appleAuthService");
	const signingSecret = getAppleSigningSecret(event);
	const state = randomBytes(32).toString("base64url");
	const attemptCookies = appleAttemptCookieNames(state);

	if (linkToken) {
		const linkUserId = await appleAuthService.verifyLinkToken(linkToken, undefined, signingSecret);
		if (linkUserId == null) {
			clearPreStartAppleCookies(event);
			return sendRedirect(event, "/settings?autherror=Apple link attempt expired, please try again");
		}

		const boundLinkToken = await appleAuthService.createLinkToken(
			linkUserId,
			APPLE_LINK_MAX_AGE_SECONDS,
			state,
			signingSecret,
		);
		if (boundLinkToken == null) {
			clearPreStartAppleCookies(event);
			return sendRedirect(event, "/settings?autherror=Apple sign-in is not configured");
		}

		// Consume shared pre-start cookies and bind this attempt to its own cookies.
		takeOAuthSignupTimezone(event, "apple");
		deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
		deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);
		setCookie(event, attemptCookies.link, boundLinkToken, {
			...APPLE_ATTEMPT_COOKIE_OPTIONS,
			maxAge: APPLE_LINK_MAX_AGE_SECONDS,
		});
	} else {
		const validSignin = await appleAuthService.verifySigninToken(signinToken!, undefined, signingSecret);
		if (!validSignin) {
			clearPreStartAppleCookies(event);
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		const boundSigninToken = await appleAuthService.createSigninToken(
			state,
			APPLE_SIGNIN_MAX_AGE_SECONDS,
			signingSecret,
		);
		if (boundSigninToken == null) {
			clearPreStartAppleCookies(event);
			return sendRedirect(event, "/login?error=apple_oauth_failed");
		}

		// Consume shared pre-start cookies (including signup timezone) and move
		// them into attempt-scoped cookies so concurrent tabs cannot collide.
		const signupTimezone = takeOAuthSignupTimezone(event, "apple");
		deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
		deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);
		setCookie(event, attemptCookies.signin, boundSigninToken, {
			...APPLE_ATTEMPT_COOKIE_OPTIONS,
			maxAge: APPLE_SIGNIN_MAX_AGE_SECONDS,
		});
		if (signupTimezone) {
			setCookie(event, attemptCookies.timezone, signupTimezone, {
				...APPLE_ATTEMPT_COOKIE_OPTIONS,
				maxAge: APPLE_SIGNIN_MAX_AGE_SECONDS,
			});
		}
	}

	setCookie(event, attemptCookies.state, state, {
		...APPLE_ATTEMPT_COOKIE_OPTIONS,
		maxAge: NUXT_AUTH_STATE_MAX_AGE_SECONDS,
	});

	const requestURL = getRequestURL(event);
	const redirectURL = appleConfig.redirectURL || `${requestURL.protocol}//${requestURL.host}${requestURL.pathname}`;
	const scope = Array.isArray(appleConfig.scope)
		? appleConfig.scope.join(" ")
		: appleConfig.scope || "name email";

	const authorizationURL = new URL(appleConfig.authorizationURL || APPLE_AUTHORIZATION_URL);
	if (appleConfig.authorizationParams && typeof appleConfig.authorizationParams === "object") {
		for (const [key, value] of Object.entries(appleConfig.authorizationParams)) {
			if (RESERVED_AUTHORIZATION_PARAMS.has(key) || value == null) continue;
			if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
				authorizationURL.searchParams.set(key, String(value));
			}
		}
	}
	authorizationURL.searchParams.set("response_type", "code");
	authorizationURL.searchParams.set("response_mode", "form_post");
	authorizationURL.searchParams.set("client_id", appleConfig.clientId);
	authorizationURL.searchParams.set("redirect_uri", redirectURL);
	authorizationURL.searchParams.set("scope", scope);
	authorizationURL.searchParams.set("state", state);

	return sendRedirect(event, authorizationURL.toString());
});
