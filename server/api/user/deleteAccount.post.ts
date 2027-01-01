import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { AccountDeletionOutcome } from "~/utils/server/services/interfaces/IUserService";
import {
	AccountBillingUnconfirmedError,
	AccountStillSubscribedError,
	InvalidAccountDeletionTokenError,
} from "~/utils/server/services/interfaces/IUserService";
import { APPLE_ACCESS_REMAINS_MESSAGE } from "~~/shared/utils/appleAccess";
import { readJsonObject } from "~~/server/utils/readJsonObject";

defineRouteMeta({
	openAPI: {
		summary: "Delete the account and everything in it",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							password: {
								type: "string",
								description: "Required for an account that has a password",
							},
							token: {
								type: "string",
								description: "The emailed code, required for an account without a password",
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
										"string",
										"null",
									],
									description: "In words for the user: why the account was not deleted, or, when it was, what is left for them to do, if anything",
								},
							},
						},
					},
				},
			},
		},
	},
});

// Permanently deletes the signed-in user's account and all of their data.
// Accepts session or device-token auth (App Store guideline 5.1.1(v) requires
// in-app deletion). Requires fresh confirmation either way: the account
// password, or — for OAuth-only accounts with no password — an emailed
// confirmation code (see /api/email/startAccountDeletion). User-facing copy
// lives in the ResponseObject; Message stays developer/debug focused.
export default defineEventHandler(async (event) => {
	const sessionUser = await authorizeRequest(event);
	const body = await readJsonObject(event);
	const { password, token } = body ?? {};

	const userService = resolve(event, "userService");

	const user = await userService.getUserById(sessionUser.id);
	if (user == null) {
		return new ActionResult<string>(false, "User not found", "Your account could not be found.");
	}

	// The proof has to be a string; anything else is refused before it costs
	// an attempt or reaches the password check, which would throw on it.
	const passwordInput = typeof password === "string" && password.length > 0 ? password : null;
	const tokenInput = typeof token === "string" && token.trim().length > 0 ? token : null;

	if (user.Password != null && passwordInput == null) {
		return new ActionResult<string>(false, "Password is required", "Please enter your password to confirm.");
	}
	if (user.Password == null && tokenInput == null) {
		return new ActionResult<string>(
			false,
			"Token not provided",
			"The confirmation code is missing, invalid, or expired. Please request a new one.",
		);
	}

	// Checking the proof is where a caller who holds a session or an API key
	// but not the password could guess it, so each check spends an attempt,
	// per account, as an email change does. Fails closed.
	const rateLimitService = resolve(event, "rateLimitService");
	const limit = await rateLimitService.consume("accountDeletionProof", String(user.Id), getClientIp(event));
	if (!limit.Allowed) {
		return new ActionResult<string>(
			false,
			"Too many attempts",
			"Too many attempts. Please wait a while before trying again.",
		);
	}

	let deletionToken: string | undefined;
	if (user.Password != null) {
		const validPassword = await verifyPassword(user.Password, passwordInput!);
		if (!validPassword) {
			return new ActionResult<string>(false, "Invalid password", "The password you entered is incorrect.");
		}
	} else {
		deletionToken = tokenInput!;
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

	let outcome: AccountDeletionOutcome;
	try {
		outcome = await userService.deleteAccount(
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
		if (error instanceof AccountBillingUnconfirmedError) {
			return new ActionResult<string>(
				false,
				"Billing state unconfirmed",
				"We couldn't confirm with Paddle, our payment provider, that you won't be charged again, so nothing was deleted. Please try again in a few minutes.",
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

	return new ActionResult<string | null>(
		true,
		"Account deleted",
		outcome.AppleAccessRemains ? APPLE_ACCESS_REMAINS_MESSAGE : null,
	);
});
