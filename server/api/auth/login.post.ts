import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const { email, password, rememberMe } = await readBody(event);

	if (!email || !password) {
		return new ActionResult<null>(false, "Email and password are required", null);
	}

	const userService = event.context.container.resolve("userService");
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
			loggedIn: true,
		},
		{
			maxAge: rememberMe ? 60 * 60 * 24 * 365 : undefined,
		},
	);

	return new ActionResult<null>(true, "Login successful", null);
});
