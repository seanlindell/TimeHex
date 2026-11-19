import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const { email, password, rememberMe } = await readBody(event);

	if (!email || !password) {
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

	const emailKey = String(email).trim().toLowerCase();
	const emailLimit = await rateLimitService.consume("loginEmail", emailKey, ip);
	if (!emailLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (loginEmail)", null);
	}

	const userService = resolve(event, "userService");
	const user = await userService.getUserByEmail(email);

	if (user == null || user.Password == null) {
		return new ActionResult<null>(false, "Invalid credentials", null);
	}

	const validPassword = await verifyPassword(user.Password, password);

	if (!validPassword) {
		return new ActionResult<null>(false, "Invalid credentials", null);
	}

	await setUserSession(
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
