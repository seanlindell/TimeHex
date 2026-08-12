import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";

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
	if (process.env.SIGNUPS_ENABLED !== "true") {
		return new ActionResult<null>(false, "Not accepting signups right now.", null);
	}

	const { username, email, password, retypePassword, timezone, turnstileToken, deviceName } = await readBody(event); // invitationCode

	if (!username || !email || !password) {
		return new ActionResult<null>(false, "Username, email, and password are required", null);
	}

	// Consumed before any validation so failed attempts count too, and before
	// the Turnstile round-trip so a flood can't be turned into outbound
	// requests to Cloudflare.
	const rateLimitService = event.context.container.resolve("rateLimitService");

	const ip = getRequestIP(event, { xForwardedFor: true }) ?? "unknown";
	const ipLimit = await rateLimitService.consume("signupIp", ip);
	if (!ipLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (signupIp)", null);
	}

	const isNativeClient = typeof deviceName === "string" && deviceName.trim().length > 0;

	// Passes when Turnstile is not configured — an instance without Cloudflare
	// keys must still be able to accept signups.
	if (!isNativeClient && !(await verifyTurnstileIfConfigured(turnstileToken, event))) {
		return new ActionResult<null>(false, "Invalid Cloudflare Turnstile Attempt", null);
	}

	// if (invitationCode != process.env.INVITATION_CODE) {
	// 	return new ActionResult<null>(false, "Invalid invitation code", null);
	// }

	if (password !== retypePassword) {
		return new ActionResult<null>(false, "Passwords do not match", null);
	}

	const userService = event.context.container.resolve("userService");

	// users.email is unique, so without this check a duplicate signup surfaces
	// as a 500 from the insert rather than something a client can show.
	const existingUser = await userService.getUserByEmail(email);

	if (existingUser != null) {
		return new ActionResult<null>(false, "Email already in use", null);
	}

	const userId = await userService.createUser({
		username: username,
		email: email,
		password: await hashPassword(password),
		timezone: timezone,
		googleId: undefined,
		emailVerified: false,
	});

	// Best effort: the account exists either way and the user can resend from
	// settings, so a mail failure must not fail the signup. With no email
	// provider configured there is nothing to send and the account simply
	// stays unverified, which only costs the user password reset.
	if (isEmailDeliveryConfigured()) {
		const emailService = event.context.container.resolve("emailService");
		const verificationSent = await emailService.sendVerificationEmail(userId, email).catch((error) => {
			console.error("signup: failed to send verification email", error);
			return false;
		});

		if (!verificationSent) {
			console.error(`signup: verification email not sent for user ${userId}`);
		}
	}
	else {
		console.warn(`signup: email delivery is not configured, user ${userId} created without a verification email`);
	}

	if (isNativeClient) {
		const apiKeyService = event.context.container.resolve("apiKeyService");
		const newKey = await apiKeyService.createApiKey(userId, String(deviceName).trim(), "edit");

		if (newKey == null) {
			return new ActionResult<null>(false, "deviceName must not be empty", null);
		}

		return new ActionResult<NewApiKeyView>(true, "Signup successful", newKey);
	}

	await setUserSession(event, {
		user: {
			id: userId,
			username: username,
			email: email,
			emailVerified: false,
		},
		secure: {
			userId: userId,
		},
		loggedInAt: new Date(),
		loggedIn: true,
	});

	return new ActionResult<null>(true, "Signup successful", null);
});
