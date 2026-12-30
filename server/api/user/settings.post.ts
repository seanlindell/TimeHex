import { authorizeRequestDetailed } from "~/utils/authorizeRequest";
import { logServerError } from "~~/shared/server/errorLog";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { SettingsSaveView } from "~~/shared/types/view/SettingsSaveView";
import type { UpdateSettingsInput } from "~/utils/server/services/interfaces/ISettingsService";
import { readJsonObject } from "~~/server/utils/readJsonObject";

defineRouteMeta({
	openAPI: {
		summary: "Change the account's settings",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							partial: {
								type: "boolean",
								description: "Send `true` to change only the fields present. Without it, `email`, `timeZoneId` and `entryFillType` are required.",
							},
							username: {
								type: "string",
								description: "1 to 255 characters",
							},
							email: {
								type: "string",
								description: "Changing it takes `currentPassword` or, for an account without a password, a recent browser sign-in. It then waits for the new address to confirm it, unless the server sends no email.",
							},
							currentPassword: {
								type: "string",
								description: "Needed only to change `email`",
							},
							timeZoneId: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
								description: "An `Id` from `GET /api/utilities/timezones`",
							},
							entryFillType: {
								type: "string",
								enum: [
									"end_time",
									"start_time",
									"split_time",
								],
							},
							percentage_calculation_type: {
								type: "string",
								enum: [
									"weight_per_goal",
									"weight_per_minute",
								],
							},
							dayCompletionStyle: {
								type: "string",
								enum: [
									"dot",
									"corner_dot",
									"bar",
									"blocks",
									"ticks",
									"underline",
									"top_stripe",
									"left_rail",
									"tint",
									"tint_border",
									"colored_text",
								],
							},
							forgottenTimerHours: {
								type: "integer",
								minimum: 0,
								maximum: 24,
								description: "0 turns the reminder off",
							},
							clockFormat: {
								type: "string",
								enum: [
									"automatic",
									"12_hour",
									"24_hour",
								],
							},
						},
					},
				},
			},
		},
		responses: {
			200: {
				description: "An ActionResult; check Success. A refused save changes nothing and says why in Message, except that when only the confirmation email of an address change could not be sent, the other fields were saved.",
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
										"object",
										"null",
									],
									description: "Null when the save was refused",
									required: [
										"PendingEmail",
									],
									properties: {
										PendingEmail: {
											type: [
												"string",
												"null",
											],
											description: "The new address a confirmation link was just sent to, if the save asked for one",
										},
									},
								},
							},
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const { user, via, signedInAt, sessionMaxAge } = await authorizeRequestDetailed(event);

	const body = await readJsonObject(event);
	if (body == null) {
		return new ActionResult<null>(false, "Request body must be a JSON object", null);
	}

	const { partial, username, email, currentPassword, timeZoneId, entryFillType, percentage_calculation_type, dayCompletionStyle, forgottenTimerHours, clockFormat } =
		body;

	// Checking a password is crypto, which stays in the endpoint; whether this
	// save needs one (only an email change does) is the service's decision.
	const passwordProvided = typeof currentPassword === "string" && currentPassword.length > 0;
	let verifiedPasswordHash: string | null = null;
	const settingsService = resolve(event, "settingsService");
	if (passwordProvided && await settingsService.isEmailChange(user.id, email)) {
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
			clockFormat,
		} as UpdateSettingsInput,
		{
			VerifiedPasswordHash: verifiedPasswordHash,
			PasswordProvided: passwordProvided,
			BrowserSignedInAt: via === "session" ? signedInAt : null,
		},
		// An email change waits for the new address to confirm it (#319),
		// which takes an email provider to mail the link; without one it
		// applies at once, as no reset link could reach either address.
		{ HoldEmailChange: isEmailDeliveryConfigured() },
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

	// An email change was recorded as pending: mail the confirmation link to
	// the new address and the notice to the old one (#319). The request is
	// live only once that link is accepted for delivery, so a change whose
	// mail cannot go out is withdrawn and the save reports it, keeping the
	// user on the page. It spends the same per-account limit as "Verify
	// Email", so asking again and again cannot mail strangers in a loop.
	const pending = result.PendingEmailChange;
	if (pending != null) {
		const emailService = resolve(event, "emailService");
		const limit = await resolve(event, "rateLimitService").consume("verificationEmail", String(user.id), getClientIp(event));
		const sent = limit.Allowed && await emailService
			.sendEmailChangeConfirmation(pending)
			.catch((error) => {
				logServerError("Could not send email-change confirmation", error, event);
				return false;
			});
		if (!sent) {
			await emailService.discardEmailChange(pending.Token);
			return new ActionResult<null>(
				false,
				limit.Allowed
					? `Your other settings were saved, but the confirmation email to ${pending.NewEmail} could not be sent, so your email address is unchanged. Please try again later.`
					: "Your other settings were saved, but too many emails have been sent to this account recently, so your email address is unchanged. Please wait a while before trying again.",
				null,
			);
		}
	}

	return new ActionResult<SettingsSaveView>(true, result.Message, { PendingEmail: pending?.NewEmail ?? null });
});
