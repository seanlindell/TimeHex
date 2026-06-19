import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	if (process.env.SIGNUPS_ENABLED !== "true") {
		return new ActionResult<null>(false, "Not accepting signups right now.", null);
	}

	const { username, email, password, retypePassword, timezone, turnstileToken } = await readBody(event); // invitationCode

	const turnstileResponse = await verifyTurnstileToken(turnstileToken);

	if (turnstileResponse.success === false) {
		return new ActionResult<null>(false, "Invalid Cloudflare Turnstile Attempt", null);
	}

	// if (invitationCode != process.env.INVITATION_CODE) {
	// 	return new ActionResult<null>(false, "Invalid invitation code", null);
	// }

	if (password !== retypePassword) {
		return new ActionResult<null>(false, "Passwords do not match", null);
	}

	const userService = event.context.container.resolve("userService");

	const userId = await userService.createUser({
		username: username,
		email: email,
		password: await hashPassword(password),
		timezone: timezone,
		googleId: undefined,
		emailVerified: false,
	});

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
