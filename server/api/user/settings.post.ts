import { authorizeRequestDetailed } from "~/utils/authorizeRequest";
import { logServerError } from "~~/shared/server/errorLog";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { SettingsSaveView } from "~~/shared/types/view/SettingsSaveView";
import type { UpdateSettingsInput } from "~/utils/server/services/interfaces/ISettingsService";
import { readJsonObject } from "~~/server/utils/readJsonObject";

export default defineEventHandler(async (event) => {
	const { user, via, signedInAt, sessionMaxAge } = await authorizeRequestDetailed(event);

	const body = await readJsonObject(event);
	if (body == null) {
		return new ActionResult<null>(false, "Request body must be a JSON object", null);
	}

	const { partial, username, email, currentPassword, timeZoneId, entryFillType, percentage_calculation_type, dayCompletionStyle, forgottenTimerHours } =
		body;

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
		{
			partial,
			username,
			email,
			timeZoneId,
			entryFillType,
			percentageCalculationType: percentage_calculation_type,
			dayCompletionStyle,
			forgottenTimerHours,
		} as UpdateSettingsInput,
		{ VerifiedPasswordHash: verifiedPasswordHash, BrowserSignedInAt: via === "session" ? signedInAt : null },
	);

	// Refresh the profile the session cookie carries — for a browser session
	// only. A request authorized by an API key must never leave with a session:
	// the cookie would open the session-only routes (new API keys, provider
	// links) that a key is kept out of. `setUserSession` merges the data, so
	// the sign-in time is kept; the cookie's lifetime is not data, and without
	// it the rewritten cookie would end with the browser. Passing the one the
	// session was issued with keeps its original expiry (h3 counts it from the
	// session's creation, which the rewrite keeps).
	if (result.Success && via === "session") {
		await setUserSession(
			event,
			{
				user: {
					id: user.id,
					// What the save left stored, not what was posted.
					username: result.Username ?? user.username,
					email: result.Email ?? user.email,
					emailVerified: result.MarkEmailVerified,
				},
			},
			sessionMaxAge == null ? undefined : { maxAge: sessionMaxAge },
		);
	}

	if (!result.Success) {
		return new ActionResult<null>(false, result.Message, null);
	}

	// A new address starts unverified, so send its verification link now
	// rather than leaving the user to find "Verify Email" (#287, ACC-9). Best
	// effort, as at signup: the change has committed, and the user can resend
	// from settings. It spends the same per-account limit as that button, so
	// changing the address back and forth cannot mail strangers in a loop.
	let verificationEmailSent = false;
	if (result.EmailChanged && result.Email != null && isEmailDeliveryConfigured()) {
		const limit = await resolve(event, "rateLimitService").consume("verificationEmail", String(user.id), getClientIp(event));
		if (limit.Allowed) {
			verificationEmailSent = await resolve(event, "emailService")
				.sendVerificationEmail(user.id, result.Email)
				.catch((error) => {
					logServerError("Could not send email-change verification email", error, event);
					return false;
				});
		}
	}

	return new ActionResult<SettingsSaveView>(true, result.Message, { VerificationEmailSent: verificationEmailSent });
});
