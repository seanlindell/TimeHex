import { CredentialSupersededError } from "~/utils/server/services/interfaces/IApiKeyService";
import { logServerError } from "~~/shared/server/errorLog";
import { UserIdentityConflictError } from "~/utils/server/repositories/interfaces/IUserRepository";
import { SignupsClosedError } from "~/utils/server/services/interfaces/IUserService";
import { passwordError } from "~~/shared/utils/password";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import { emailError, normalizeEmail } from "~~/shared/utils/email";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parseApiKeyName, VARCHAR_MAX_LENGTH } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		summary: "Create an account",
		security: [],
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"username",
							"email",
							"password",
							"retypePassword",
						],
						properties: {
							username: {
								type: "string",
							},
							email: {
								type: "string",
							},
							password: {
								type: "string",
							},
							retypePassword: {
								type: "string",
							},
							timezone: {
								type: "string",
								description: "IANA name",
							},
							turnstileToken: {
								type: "string",
								description: "Only for a browser signup",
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

// Account creation for both clients.
//
// Bot mitigation (see docs/ios-roadmap.md, #87): the security boundary is the
// per-IP rate limit below plus the verification email, and it applies to every
// client. Turnstile is kept on the *web* form only, as a cheap filter for
// bots that fill forms without reading the API — a caller that sends
// `deviceName` takes the native path and skips it, so the CAPTCHA is a speed
// bump, not a gate. Native clients (iOS) cannot render the widget at all.
//
// When `deviceName` is present the response carries a long-lived device token
// (a full-permission API key, exactly like /api/auth/token and /api/auth/apple);
// otherwise a browser session is opened.
export default defineEventHandler(async (event) => {
	// The cheap early answer, so a closed instance neither spends a rate-limit
	// token nor hashes a password. `createUser` re-checks under a lock.
	if (!(await areSignupsOpen(event))) {
		return new ActionResult<null>(false, "Not accepting signups right now.", null);
	}

	const body = await readJsonObject(event);
	const { username, email, password, retypePassword, timezone, turnstileToken, deviceName } = body ?? {}; // invitationCode

	if (!username || !email || !password) {
		return new ActionResult<null>(false, "Username, email, and password are required", null);
	}

	// Consumed before any validation so failed attempts count too, and before
	// the Turnstile round-trip so a flood can't be turned into outbound
	// requests to Cloudflare.
	const rateLimitService = resolve(event, "rateLimitService");

	const ip = getClientIp(event);
	const ipLimit = await rateLimitService.consume("signupIp", ip);
	if (!ipLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (signupIp)", null);
	}

	const hasDeviceName = deviceName !== undefined && deviceName !== null && deviceName !== "";
	const validatedDeviceName = hasDeviceName ? parseApiKeyName(deviceName) : null;
	if (hasDeviceName && validatedDeviceName == null) {
		return new ActionResult<null>(false, `deviceName must contain 1–${VARCHAR_MAX_LENGTH} characters`, null);
	}

	const isNativeClient = validatedDeviceName != null;

	// Passes when Turnstile is not configured — an instance without Cloudflare
	// keys must still be able to accept signups.
	if (!isNativeClient && !(await verifyTurnstileIfConfigured(turnstileToken, event))) {
		return new ActionResult<null>(false, "Invalid Cloudflare Turnstile Attempt", null);
	}

	// if (invitationCode != process.env.INVITATION_CODE) {
	// 	return new ActionResult<null>(false, "Invalid invitation code", null);
	// }

	if (typeof username !== "string" || typeof password !== "string") {
		return new ActionResult<null>(false, "Username, email, and password are required", null);
	}

	if (!username.trim() || [...username].length > VARCHAR_MAX_LENGTH || username.includes("\u0000")) {
		return new ActionResult<null>(false, `Username must contain 1–${VARCHAR_MAX_LENGTH} characters`, null);
	}

	const emailValidationError = emailError(email);
	if (emailValidationError != null) {
		return new ActionResult<null>(false, emailValidationError, null);
	}
	const normalizedEmail = normalizeEmail(email);

	const passwordValidationError = passwordError(password);
	if (passwordValidationError != null) {
		return new ActionResult<null>(false, passwordValidationError, null);
	}

	if (password !== retypePassword) {
		return new ActionResult<null>(false, "Passwords do not match", null);
	}

	const userService = resolve(event, "userService");

	// users.email is unique, so without this check a duplicate signup surfaces
	// as a 500 from the insert rather than something a client can show.
	const existingUser = await userService.getUserByEmail(normalizedEmail);

	if (existingUser != null) {
		return new ActionResult<null>(false, "Email already in use", null);
	}

	let userId: number;
	try {
		userId = await userService.createUser({
			username: username,
			email: normalizedEmail,
			password: await hashPassword(password),
			timezone: timezone,
			googleId: undefined,
			emailVerified: false,
		}, signupsEnabledByConfig());
	} catch (error) {
		// Another request took the first account while this one was hashing.
		if (error instanceof SignupsClosedError) {
			return new ActionResult<null>(false, error.message, null);
		}
		// Another concurrent signup claimed this address while this one was hashing.
		if (error instanceof UserIdentityConflictError) {
			return new ActionResult<null>(false, "Email already in use", null);
		}

		throw error;
	}

	// Best effort: the account exists either way and the user can resend from
	// settings, so a mail failure must not fail the signup. With no email
	// provider configured there is nothing to send and the account simply
	// stays unverified, which only costs the user password reset.
	if (isEmailDeliveryConfigured()) {
		const emailService = resolve(event, "emailService");
		const verificationSent = await emailService.sendVerificationEmail(userId, normalizedEmail).catch((error) => {
			logServerError("Could not send signup verification email", error, event);
			return false;
		});

		if (!verificationSent) {
			console.error(`signup: verification email not sent for user ${userId}`);
		}
	}
	else {
		console.warn(`signup: email delivery is not configured, user ${userId} created without a verification email`);
	}

	if (validatedDeviceName != null) {
		const apiKeyService = resolve(event, "apiKeyService");
		// A new account starts at session version 0 (#287). A reset landing
		// in the moments since it was created supersedes it.
		let newKey;
		try {
			newKey = await apiKeyService.createApiKey(userId, validatedDeviceName, "edit", 0);
		} catch (error) {
			if (error instanceof CredentialSupersededError) {
				return new ActionResult<null>(false, "Your sign-ins were just ended by a password reset. Sign in again.", null);
			}
			throw error;
		}

		if (newKey == null) {
			return new ActionResult<null>(false, "deviceName must not be empty", null);
		}

		return new ActionResult<NewApiKeyView>(true, "Signup successful", newKey);
	}

	// Replaced, not merged into a session the browser still has (login.post.ts).
	await replaceUserSession(event, {
		user: {
			id: userId,
			username: username,
			email: normalizedEmail,
			emailVerified: false,
		},
		secure: {
			userId: userId,
		},
		loggedInAt: new Date(),
		// Only sign-in writes this (`authorizeRequestDetailed`); nothing else may refresh it.
		signedInAt: Date.now(),
		// A new account starts at version 0 (#287).
		sessionVersion: 0,
		loggedIn: true,
	});

	return new ActionResult<null>(true, "Signup successful", null);
});
