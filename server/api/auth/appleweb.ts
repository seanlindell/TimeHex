import { logServerError } from "~~/shared/server/errorLog";
import { takeOAuthSignupTimezone } from "~~/server/utils/oauthSignupTimezone";

// Web Sign in with Apple. No method suffix on this file because the same URL
// serves two requests: the initial same-site GET (redirects to Apple) and
// Apple's cross-site form_post callback (a POST with the authorization code).
// nuxt-auth-utils exchanges the code, verifies the id_token against Apple's
// JWKS (audience = the Services ID in NUXT_OAUTH_APPLE_CLIENT_ID), and calls
// onSuccess. Requires NUXT_OAUTH_APPLE_TEAM_ID / KEY_ID / PRIVATE_KEY /
// CLIENT_ID / REDIRECT_URL.
import {
	APPLE_LINK_COOKIE,
	APPLE_LINK_COOKIE_OPTIONS,
	APPLE_LINK_FINISH_PATH,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_COOKIE_OPTIONS,
	APPLE_LINK_PENDING_MAX_AGE_SECONDS,
} from "~~/server/utils/appleLinkCookies";

export default defineOAuthAppleEventHandler({
	async onSuccess(event, { user, payload }) {
		const timezone = takeOAuthSignupTimezone(event, "apple");
		// The link cookie is read once and cleared on every callback, before
		// anything can return early, so an abandoned link attempt cannot fire
		// on a later ceremony in this browser (SEC2-1).
		const linkToken = getCookie(event, APPLE_LINK_COOKIE);
		deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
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

		// Link flow: /api/auth/applelink stashed a short-lived SameSite=None
		// cookie carrying the user id, because the Lax session cookie is not
		// sent on Apple's cross-site form_post. A link attempt stays on the
		// link path; it never signs anyone in.
		if (linkToken) {
			const linkUserId = await appleAuthService.verifyLinkToken(linkToken);
			if (linkUserId == null) {
				return sendRedirect(event, "/settings?autherror=Apple link attempt expired, please try again");
			}

			// /api/auth/applelink gated this when the flow began, but the link
			// token is good for five minutes and a suspension can land inside
			// that window. Unlike Google's callback there is no
			// `authorizeRequest` here to catch it — Apple's form_post is
			// cross-site, so the session cookie isn't sent — so recheck by id.
			// A redirect rather than the usual 403: the browser is arriving
			// from Apple, and every other failure on this path answers the
			// same way.
			if (await userService.getActiveSuspension(linkUserId) !== null) {
				return sendRedirect(event, "/settings?autherror=This account is suspended");
			}

			// Not linked here: this request carries no session, so nothing
			// says the browser is still signed in to the account that started
			// the link (it may have signed out, and another person signed in,
			// since). The verified identity goes to the same-site finish step,
			// which links only for that account's live session.
			const pendingToken = await appleAuthService.createPendingLinkToken(linkUserId, identity);
			if (pendingToken == null) {
				return sendRedirect(event, "/settings?autherror=Apple link attempt expired, please try again");
			}
			setCookie(event, APPLE_LINK_PENDING_COOKIE, pendingToken, {
				...APPLE_LINK_PENDING_COOKIE_OPTIONS,
				maxAge: APPLE_LINK_PENDING_MAX_AGE_SECONDS,
			});

			return sendRedirect(event, APPLE_LINK_FINISH_PATH);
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

	async onError(event, error) {
		takeOAuthSignupTimezone(event, "apple");
		// A failed or cancelled ceremony ends the link attempt too.
		deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
		deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);
		logServerError("Apple OAuth failed", error, event);
		return sendRedirect(event, "/login?error=apple_oauth_failed");
	},
});
