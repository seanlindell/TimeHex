import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import {
	AccountStillSubscribedError,
	InvalidAccountDeletionTokenError,
} from "~/utils/server/services/interfaces/IUserService";

// Permanently deletes the signed-in user's account and all of their data.
// Accepts session or device-token auth (App Store guideline 5.1.1(v) requires
// in-app deletion). Requires fresh confirmation either way: the account
// password, or — for OAuth-only accounts with no password — an emailed
// confirmation code (see /api/email/startAccountDeletion). User-facing copy
// lives in the ResponseObject; Message stays developer/debug focused.
export default defineEventHandler(async (event) => {
	const sessionUser = await authorizeRequest(event);
	const { password, token } = await readBody(event);

	const userService = resolve(event, "userService");

	const user = await userService.getUserById(sessionUser.id);
	if (user == null) {
		return new ActionResult<string>(false, "User not found", "Your account could not be found.");
	}

	let deletionToken: string | null | undefined;
	if (user.Password != null) {
		if (!password) {
			return new ActionResult<string>(false, "Password is required", "Please enter your password to confirm.");
		}

		const validPassword = await verifyPassword(user.Password, password);
		if (!validPassword) {
			return new ActionResult<string>(false, "Invalid password", "The password you entered is incorrect.");
		}
	} else {
		deletionToken = typeof token === "string" ? token : null;
		const emailService = resolve(event, "emailService");
		const tokenResult = await emailService.verifyAccountDeletionToken(user.Id, deletionToken);
		if (!tokenResult.Success) {
			return new ActionResult<string>(
				false,
				tokenResult.Message,
				"The confirmation code is missing, invalid, or expired. Please request a new one.",
			);
		}
	}

	try {
		await userService.deleteAccount(
			user.Id,
			deletionToken !== undefined ? { deletionToken } : undefined,
		);
	} catch (error) {
		if (error instanceof AccountStillSubscribedError) {
			return new ActionResult<string>(
				false,
				"Account still subscribed",
				"Your subscription is still active. Cancel it first, then delete your account.",
			);
		}
		if (error instanceof InvalidAccountDeletionTokenError) {
			return new ActionResult<string>(
				false,
				"Invalid account deletion token",
				"The confirmation code is missing, invalid, or expired. Please request a new one.",
			);
		}
		throw error;
	}
	await clearUserSession(event);

	return new ActionResult<null>(true, "Account deleted", null);
});
