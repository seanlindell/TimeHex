import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";

// Sign in with Apple for native clients (iOS) and, later, the web app. The
// client performs the Apple authorization ceremony (ASAuthorizationController)
// and posts the resulting identity token here; the server verifies it against
// Apple's JWKS and then mirrors the Google OAuth flow: link when a user is
// already authenticated, log in or sign up otherwise.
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
	const { identityToken, nonce, fullName, deviceName } = await readBody(event);

	if (!identityToken) {
		return new ActionResult<null>(false, "identityToken is required", null);
	}

	// No CAPTCHA here (native clients can't render Turnstile); bound the JWKS
	// and DB work per source IP instead. Consumed before verification so
	// invalid tokens count too.
	const rateLimitService = event.context.container.resolve("rateLimitService");
	const ip = getRequestIP(event, { xForwardedFor: true }) ?? "unknown";
	const ipLimit = await rateLimitService.consume("appleAuthIp", ip);
	if (!ipLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (appleAuthIp)", null);
	}

	const appleAuthService = event.context.container.resolve("appleAuthService");
	const identity = await appleAuthService.verifyIdentityToken(
		String(identityToken),
		nonce ? String(nonce) : undefined,
	);

	if (identity == null) {
		return new ActionResult<null>(false, "Invalid Apple identity token", null);
	}

	const userService = event.context.container.resolve("userService");
	const currentLoggedInUser = await authorizeRequest(event).catch(() => null);

	if (currentLoggedInUser) {
		// Link the Apple account to the already-authenticated user.
		const alreadyLinkedUser = await userService.getUserByAppleId(identity.AppleUserId);

		if (alreadyLinkedUser != null && alreadyLinkedUser.Id !== currentLoggedInUser.id) {
			return new ActionResult<null>(false, "This Apple account is already linked to another user", null);
		}

		if (alreadyLinkedUser == null) {
			await userService.linkAppleAccount(currentLoggedInUser.id, identity.AppleUserId);
		}

		return new ActionResult<null>(true, "Apple account linked", null);
	}

	// Not authenticated: find the account by Apple user id, falling back to the
	// (Apple-verified) email — the same implicit email linking the Google flow
	// does. Relay emails won't match an existing account, so the Apple user id
	// is persisted on first login to keep future logins working.
	const existingUsers = identity.Email != null
		? await userService.getUsersByEmailOrAppleId(identity.Email, identity.AppleUserId)
		: [await userService.getUserByAppleId(identity.AppleUserId)].filter((user) => user != null);

	const matchedUser =
		existingUsers.find((user) => user.AppleId === identity.AppleUserId) ?? existingUsers[0];

	let userId: number;
	let username: string;
	let email: string;
	let emailVerified: boolean;

	if (matchedUser != null) {
		if (matchedUser.AppleId == null) {
			await userService.linkAppleAccount(matchedUser.Id, identity.AppleUserId);
		}

		userId = matchedUser.Id;
		username = matchedUser.Username;
		email = matchedUser.Email;
		emailVerified = matchedUser.EmailVerified;
	} else {
		if (process.env.SIGNUPS_ENABLED !== "true") {
			return new ActionResult<null>(false, "Not accepting signups right now.", null);
		}

		if (identity.Email == null) {
			// Apple omits the email claim in rare cases (e.g. a stale
			// authorization); without it there is no account to create.
			return new ActionResult<null>(false, "Apple did not provide an email for this account", null);
		}

		// Apple only sends the name on first authorization; fall back to the
		// email's local part (which for relay addresses is an opaque handle).
		const providedName = typeof fullName === "string" ? fullName.trim() : "";
		username = providedName.length > 0 ? providedName : identity.Email.split("@")[0]!;
		email = identity.Email;
		emailVerified = identity.EmailVerified;

		userId = await userService.createUser({
			username: username,
			email: email,
			appleId: identity.AppleUserId,
			emailVerified: emailVerified,
			password: undefined,
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		});
	}

	if (deviceName) {
		const apiKeyService = event.context.container.resolve("apiKeyService");
		const newKey = await apiKeyService.createApiKey(userId, String(deviceName).trim(), "edit");

		if (newKey == null) {
			return new ActionResult<null>(false, "deviceName must not be empty", null);
		}

		return new ActionResult<NewApiKeyView>(true, "Device token created", newKey);
	}

	await setUserSession(
		event,
		{
			user: {
				id: userId,
				username: username,
				email: email,
				emailVerified: emailVerified,
			},
			secure: {
				userId: userId,
			},
			loggedInAt: new Date(),
			loggedIn: true,
		},
		{
			maxAge: 60 * 60 * 24 * 100,
		},
	);

	return new ActionResult<null>(true, "Signed in with Apple", null);
});
