import { authorizeRequestDetailed } from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const { user, via, signedInAt } = await authorizeRequestDetailed(event);

	const { username, email, currentPassword, timeZoneId, entryFillType, percentage_calculation_type, dayCompletionStyle } =
		await readBody(event);

	// Checking a password is crypto, which stays in the endpoint; whether this
	// save needs one (only an email change does) is the service's decision.
	let verifiedPasswordHash: string | null = null;
	const settingsService = resolve(event, "settingsService");
	if (typeof currentPassword === "string" && currentPassword.length > 0 && await settingsService.isEmailChange(user.id, email)) {
		// Only an account that has a password spends an attempt: one without
		// (Google or Apple only) has nothing to check, and the recent sign-in
		// rule decides for it.
		const account = await resolve(event, "userService").getUserById(user.id);
		if (account?.Password != null) {
			const rateLimitService = resolve(event, "rateLimitService");
			const limit = await rateLimitService.consume("emailChangePassword", String(user.id), getClientIp(event));
			if (!limit.Allowed) {
				return new ActionResult<null>(false, "Too many password attempts. Please wait a while before trying again.", null);
			}

			if (await verifyPassword(account.Password, currentPassword)) {
				verifiedPasswordHash = account.Password;
			}
		}
	}

	const result = await settingsService.updateUserSettings(
		{ id: user.id, username: user.username, email: user.email, emailVerified: user.emailVerified },
		{ username, email, timeZoneId, entryFillType, percentageCalculationType: percentage_calculation_type, dayCompletionStyle },
		{ VerifiedPasswordHash: verifiedPasswordHash, BrowserSignedInAt: via === "session" ? signedInAt : null },
	);

	// Refresh the profile the session cookie carries — for a browser session
	// only. A request authorized by an API key must never leave with a session:
	// the cookie would open the session-only routes (new API keys, provider
	// links) that a key is kept out of. `setUserSession` merges, so the
	// session's sign-in time and lifetime are kept.
	if (result.Success && via === "session") {
		await setUserSession(event, {
			user: {
				id: user.id,
				// What the save left stored, not what was posted.
				username: result.Username ?? username,
				email: result.Email ?? String(email).trim(),
				emailVerified: result.MarkEmailVerified,
			},
		});
	}

	return new ActionResult<null>(result.Success, result.Message, null);
});
