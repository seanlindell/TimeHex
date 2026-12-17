import { ActionResult } from "~~/shared/types/view/ActionResult";
import { normalizeEmail } from "~~/shared/utils/email";
import { readJsonObject } from "~~/server/utils/readJsonObject";

export default defineEventHandler(async (event) => {
	const body = await readJsonObject(event);
	const { email, password, rememberMe } = body ?? {};
	const normalizedEmail = normalizeEmail(email);

	if (typeof email !== "string" || typeof password !== "string" || normalizedEmail.length === 0 || !password) {
		return new ActionResult<null>(false, "Email and password are required", null);
	}

	// This form has never had a CAPTCHA, so throttle credential guessing per
	// source IP and per target email, the same way /api/auth/token does. Both
	// are consumed before verification so failed attempts count too.
	const rateLimitService = resolve(event, "rateLimitService");

	const ip = getClientIp(event);
	const ipLimit = await rateLimitService.consume("loginIp", ip);
	if (!ipLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (loginIp)", null);
	}

	// Per email and address first, so a stranger spending this email's budget
	// from their own address leaves the owner's intact (#286, SEC-13); the
	// looser per-email backstop still bounds guessing spread across addresses.
	const emailIpLimit = await rateLimitService.consume("loginEmailIp", normalizedEmail, ip);
	if (!emailIpLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (loginEmailIp)", null);
	}

	const emailLimit = await rateLimitService.consume("loginEmail", normalizedEmail, ip);
	if (!emailLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (loginEmail)", null);
	}

	const userService = resolve(event, "userService");
	const user = await userService.getUserByEmail(normalizedEmail);

	// The same password check runs whether or not the account exists, so the
	// response time does not tell the two apart (#286, SEC-8).
	const validPassword = await verifyAccountPassword(user?.Password, password);

	if (user == null || !validPassword) {
		return new ActionResult<null>(false, "Invalid credentials", null);
	}

	// A sign-in replaces whatever session the browser still has rather than
	// merging into it: a merge keeps every field this one leaves unset, so
	// signing in without Remember Me over a Remember Me session would inherit
	// its `sessionMaxAge`, and the next settings save would make the cookie
	// persistent again. The same goes for every other sign-in handler.
	await replaceUserSession(
		event,
		{
			user: {
				id: user.Id,
				username: user.Username,
				email: user.Email,
				emailVerified: user.EmailVerified,
			},
			secure: {
				userId: user.Id,
			},
			loggedInAt: new Date(),
			// Only sign-in writes this (`authorizeRequestDetailed`); nothing else may refresh it.
			signedInAt: Date.now(),
			// The account's session version now; a password reset or change raises it and ends this session (#287).
			sessionVersion: user.SessionVersion,
			// The lifetime, so a later rewrite of the cookie can keep it.
			sessionMaxAge: rememberMe ? 60 * 60 * 24 * 365 : null,
			loggedIn: true,
		},
		{
			maxAge: rememberMe ? 60 * 60 * 24 * 365 : undefined,
		},
	);

	return new ActionResult<null>(true, "Login successful", null);
});
