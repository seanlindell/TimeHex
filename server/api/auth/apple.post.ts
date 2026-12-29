import { CredentialSupersededError } from "~/utils/server/services/interfaces/IApiKeyService";
import { authorizeRequestDetailed, type AuthorizedRequest } from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parseApiKeyName, VARCHAR_MAX_LENGTH } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		summary: "Sign in with an Apple identity token",
		security: [],
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"identityToken",
							"nonce",
						],
						properties: {
							identityToken: {
								type: "string",
							},
							nonce: {
								type: "string",
							},
							authorizationCode: {
								type: "string",
								description: "The code Apple returned with the token. The server uses it only so it can revoke the sign-in when the account is deleted.",
							},
							fullName: {
								type: "string",
								description: "Apple gives it on the first authorization only",
							},
							timezone: {
								type: "string",
								description: "IANA name, for a new account",
							},
							deviceName: {
								type: "string",
								description: "Names the API key the response then carries. Without it a browser session is opened instead.",
							},
						},
					},
				},
			},
		},
		responses: {
			200: {
				description: "An ActionResult; check Success.",
				content: {
					"application/json": {
						schema: {
							type: "object",
							required: [
								"Success",
								"Message",
								"ResponseObject",
							],
							properties: {
								Success: {
									type: "boolean",
								},
								Message: {
									type: "string",
								},
								ResponseObject: {
									type: [
										"object",
										"null",
									],
									oneOf: [
										{
											$ref: "#/components/schemas/NewApiKey",
										},
										{
											type: "null",
										},
									],
								},
							},
						},
					},
				},
			},
		},
	},
});

// Sign in with Apple for native clients (iOS). The client performs the Apple
// authorization ceremony (ASAuthorizationController) and posts the resulting
// identity token here; the server verifies it against Apple's JWKS and then
// mirrors the Google OAuth flow: link when a browser session is signed in,
// log in or sign up otherwise. The web app uses /api/auth/appleweb instead.
//
// An API key never links (SEC-3): a linked Apple ID is a sign-in of its own
// that outlives revoking the key, so a leaked `edit` key must not be able to
// add one. The iOS app calls this route only to sign in, before it holds a
// key (`APIClient+Auth.swift`), so it is unaffected.
//
// Apple only provides the user's name on the very first authorization, so the
// client passes it along as `fullName` when it has one. The email in the token
// may be a private-relay address (@privaterelay.appleid.com); it is treated
// like any other email.
//
// `authorizationCode` is optional and never decides the sign-in: it is traded
// for the refresh token that deleting the account revokes
// (`IAppleTokenService`), and apps from before it send none.
//
// When `deviceName` is present the response carries a long-lived device token
// (a full-permission API key, exactly like /api/auth/token); otherwise a
// browser session is opened.
export default defineEventHandler(async (event) => {
	const body = await readJsonObject(event);
	const { identityToken, nonce, authorizationCode, fullName, timezone, deviceName } = body ?? {};

	if (typeof identityToken !== "string" || identityToken.length === 0) {
		return new ActionResult<null>(false, "identityToken is required", null);
	}

	// Required (#287, SEC-4): the nonce binds the token to the sign-in that
	// asked for it, so a captured token cannot be replayed. The iOS app has
	// always sent one.
	if (typeof nonce !== "string" || nonce.length === 0) {
		return new ActionResult<null>(false, "nonce is required", null);
	}

	const hasDeviceName = deviceName !== undefined && deviceName !== null && deviceName !== "";
	const validatedDeviceName = hasDeviceName ? parseApiKeyName(deviceName) : null;
	if (hasDeviceName && validatedDeviceName == null) {
		return new ActionResult<null>(false, `deviceName must contain 1–${VARCHAR_MAX_LENGTH} characters`, null);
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
		identityToken,
		nonce,
	);

	if (identity == null) {
		return new ActionResult<null>(false, "Invalid Apple identity token", null);
	}

	// Once the identity is on an account, not before: a refused sign-in has
	// nothing to revoke later.
	const keepAppleToken = async (userId: number) => {
		if (typeof authorizationCode !== "string" || authorizationCode.length === 0) return;
		const appleTokenService = resolve(event, "appleTokenService");
		const refreshToken = await appleAuthService.exchangeNativeAuthorizationCode(authorizationCode, identity);
		await appleTokenService.saveToken(
			userId,
			identity.AppleUserId,
			appleTokenService.sealToken(identity.ClientId, refreshToken),
		);
	};

	const userService = resolve(event, "userService");
	let authorized: AuthorizedRequest | null = null;
	try {
		authorized = await authorizeRequestDetailed(event);
	} catch (error) {
		// 401 means the caller is not signed in (the normal native sign-in
		// path). 403s from `authorizeRequestDetailed` — a read-only API key
		// or a suspended account — must not fall through into sign-in.
		const statusCode = typeof error === "object" && error !== null && "statusCode" in error
			? (error as { statusCode?: unknown }).statusCode
			: undefined;
		if (statusCode !== 401) {
			const code = typeof error === "object" && error !== null && "data" in error
				? (error as { data?: { code?: unknown } }).data?.code
				: undefined;
			if (code === "read_only_key") {
				return new ActionResult<null>(
					false,
					"Linking a sign-in method needs a signed-in browser session, not an API key",
					null,
				);
			}
			throw error;
		}
	}

	if (authorized?.via === "apiKey") {
		return new ActionResult<null>(
			false,
			"Linking a sign-in method needs a signed-in browser session, not an API key",
			null,
		);
	}

	if (authorized) {
		// Link the Apple account to the user signed in in this browser.
		const linkOutcome = await userService.tryLinkAppleAccount(authorized.user.id, identity, authorized.sessionVersion ?? 0);

		if (linkOutcome === "conflict") {
			return new ActionResult<null>(
				false,
				"This sign-in method cannot be linked",
				null,
			);
		}

		await keepAppleToken(authorized.user.id);

		return new ActionResult<null>(true, "Apple account linked", null);
	}

	const loginOutcome = await userService.findOrCreateAppleUser(
		identity,
		typeof fullName === "string" ? fullName : undefined,
		timezone,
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

	await keepAppleToken(loginOutcome.UserId);

	if (validatedDeviceName != null) {
		const apiKeyService = resolve(event, "apiKeyService");
		let newKey;
		try {
			newKey = await apiKeyService.createApiKey(
				loginOutcome.UserId,
				validatedDeviceName,
				"edit",
				loginOutcome.SessionVersion,
			);
		} catch (error) {
			if (error instanceof CredentialSupersededError) {
				return new ActionResult<null>(false, "Your sign-ins were just ended by a password reset or change. Sign in again.", null);
			}
			throw error;
		}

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

	return new ActionResult<null>(true, "Signed in with Apple", null);
});
