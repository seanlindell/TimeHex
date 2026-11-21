import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";

// Sign in with Apple for native clients (iOS). The client performs the Apple
// authorization ceremony (ASAuthorizationController) and posts the resulting
// identity token here; the server verifies it against Apple's JWKS and then
// mirrors the Google OAuth flow: link when a user is already authenticated,
// log in or sign up otherwise. The web app uses /api/auth/appleweb instead.
//
// Apple only provides the user's name on the very first authorization, so the
// client passes it along as `fullName` when it has one. The email in the token
// may be a private-relay address (@privaterelay.appleid.com); it is treated
// like any other email.
//
// When `deviceName` is present the response carries a long-lived device token
// (a full-permission API key, exactly like /api/auth/token); otherwise a
// browser session is opened.
export default defineEventHandler(async (event) => {
	const { identityToken, nonce, fullName, timezone, deviceName } =
		await readBody(event);

	if (!identityToken) {
		return new ActionResult<null>(false, "identityToken is required", null);
	}

	// No CAPTCHA here (native clients can't render Turnstile); bound the JWKS
	// and DB work per source IP instead. Consumed before verification so
	// invalid tokens count too.
	const rateLimitService = resolve(event, "rateLimitService");
	const ip = getClientIp(event);
	const ipLimit = await rateLimitService.consume("appleAuthIp", ip);
	if (!ipLimit.Allowed) {
		return new ActionResult<null>(
			false,
			"Rate limit exceeded (appleAuthIp)",
			null,
		);
	}

	const appleAuthService = resolve(event, "appleAuthService");
	const identity = await appleAuthService.verifyIdentityToken(
		String(identityToken),
		nonce ? String(nonce) : undefined,
	);

	if (identity == null) {
		return new ActionResult<null>(false, "Invalid Apple identity token", null);
	}

	const userService = resolve(event, "userService");
	const currentLoggedInUser = await authorizeRequest(event).catch(() => null);

	if (currentLoggedInUser) {
		// Link the Apple account to the already-authenticated user.
		const linkOutcome = await userService.tryLinkAppleAccount(currentLoggedInUser.id, identity);

		if (linkOutcome === "conflict") {
			return new ActionResult<null>(
				false,
				"This sign-in method cannot be linked",
				null,
			);
		}

		return new ActionResult<null>(true, "Apple account linked", null);
	}

	let signupTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	if (typeof timezone === "string" && timezone.trim().length > 0) {
		try {
			// Validate the IANA identifier before handing it to account creation.
			new Intl.DateTimeFormat("en-US", { timeZone: timezone.trim() }).format();
			signupTimezone = timezone.trim();
		} catch {
			// Fall back to the server timezone for malformed non-native requests.
		}
	}

	const loginOutcome = await userService.findOrCreateAppleUser(
		identity,
		typeof fullName === "string" ? fullName : undefined,
		signupTimezone,
		signupsEnabledByConfig(),
	);

	if (loginOutcome.Status === "signups_disabled") {
		return new ActionResult<null>(
			false,
			"Not accepting signups right now.",
			null,
		);
	}

	if (loginOutcome.Status === "email_missing") {
		return new ActionResult<null>(
			false,
			"Apple did not provide an email for this account",
			null,
		);
	}

	if (loginOutcome.Status === "identity_conflict") {
		return new ActionResult<null>(false, "Apple sign-in failed", null);
	}

	if (loginOutcome.Status === "unverified_account") {
		// Native sign-in: web Settings offers Apple linking only when web
		// Apple sign-in is configured on this instance.
		return new ActionResult<null>(false, unverifiedAccountMessage("Apple", isAppleWebOAuthConfigured()), null);
	}

	if (deviceName) {
		const apiKeyService = resolve(event, "apiKeyService");
		const newKey = await apiKeyService.createApiKey(
			loginOutcome.UserId,
			String(deviceName).trim(),
			"edit",
		);

		if (newKey == null) {
			return new ActionResult<null>(
				false,
				"deviceName must not be empty",
				null,
			);
		}

		return new ActionResult<NewApiKeyView>(
			true,
			"Device token created",
			newKey,
		);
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

	return new ActionResult<null>(true, "Signed in with Apple", null);
});
