import { authorizeRequestDetailed } from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { passwordError } from "~~/shared/utils/password";
import { readJsonObject } from "~~/server/utils/readJsonObject";

// Change the password from the settings page (#287, ACC-4), without email:
// the emailed reset was the only way, so on an instance with no email
// provider, or for an unverified address, a password could never change.
//
// Session-only, like minting an API key: a password is a sign-in of its own,
// so a leaked key must not be able to replace it. The current password is
// required as well, and every attempt spends a per-account limit first, so a
// borrowed browser cannot guess it either.
//
// A change ends every other session (raising the account's session version)
// and keeps this one, by stamping the new version into its cookie. API keys
// are kept: the owner is signed in and sees them on the same page. Outstanding
// reset links are cancelled with the change.
//
// An account without a password (Google or Apple only) cannot set one here;
// the emailed reset still can.
export default defineEventHandler(async (event) => {
	const { user, via, sessionMaxAge } = await authorizeRequestDetailed(event);
	if (via !== "session") {
		return new ActionResult<null>(false, "Changing the password needs a signed-in browser session, not an API key", null);
	}

	const body = await readJsonObject(event);
	const { currentPassword, newPassword, retypePassword } = body ?? {};

	if (typeof currentPassword !== "string" || currentPassword.length === 0) {
		return new ActionResult<null>(false, "Current password is required", null);
	}

	const newPasswordError = passwordError(newPassword);
	if (newPasswordError != null || typeof newPassword !== "string") {
		return new ActionResult<null>(false, newPasswordError ?? "Password is required", null);
	}

	if (newPassword !== retypePassword) {
		return new ActionResult<null>(false, "Passwords do not match", null);
	}

	const userService = resolve(event, "userService");
	const account = await userService.getUserById(user.id);
	if (account == null) {
		return new ActionResult<null>(false, "Account not found", null);
	}
	if (account.Password == null) {
		return new ActionResult<null>(false, "This account has no password to change. Use Reset Password to set one.", null);
	}

	// Spent before the check, so failed guesses count.
	const rateLimitService = resolve(event, "rateLimitService");
	const limit = await rateLimitService.consume("passwordChange", String(user.id), getClientIp(event));
	if (!limit.Allowed) {
		return new ActionResult<null>(false, "Too many password attempts. Please wait a while before trying again.", null);
	}

	if (!(await verifyPassword(account.Password, currentPassword))) {
		return new ActionResult<null>(false, "Current password is incorrect", null);
	}

	const sessionVersion = await userService.changePassword(user.id, account.Password, await hashPassword(newPassword));
	if (sessionVersion == null) {
		return new ActionResult<null>(false, "The password changed while this was being saved. Please try again.", null);
	}

	// Keep this session: it proved the current password. `setUserSession`
	// merges, so only the version changes; the cookie's lifetime is passed
	// back as `settings.post` does, or it would end with the browser.
	await setUserSession(
		event,
		{ sessionVersion: sessionVersion },
		sessionMaxAge == null ? undefined : { maxAge: sessionMaxAge },
	);

	return new ActionResult<null>(true, "Password changed", null);
});
