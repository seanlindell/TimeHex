import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		summary: "Email the code that confirms deleting the account",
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
									description: "Why nothing was sent, in words for the user; null when it was",
								},
							},
						},
					},
				},
			},
		},
	},
});

// Emails the signed-in user a confirmation code for deleting their account.
// Only needed for OAuth-only accounts, which have no password to re-enter.
// Accepts session or device-token auth so native clients can offer in-app
// account deletion. User-facing copy lives in the ResponseObject; Message
// stays developer/debug focused.
export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	if (!isEmailDeliveryConfigured()) {
		return new ActionResult<string>(
			false,
			"Email delivery is not configured (RESEND_API_KEY)",
			"This server has no email provider configured, so the confirmation code can't be emailed.",
		);
	}

	const rateLimitService = resolve(event, "rateLimitService");
	const limit = await rateLimitService.consume("accountDeletionEmail", String(user.id), getClientIp(event));
	if (!limit.Allowed) {
		return new ActionResult<string>(false, "Rate limit exceeded (accountDeletionEmail)", "Too many requests. Please wait a while before trying again.");
	}

	const emailService = resolve(event, "emailService");

	const sent = await emailService.sendAccountDeletionEmail(user.id);

	return new ActionResult<string | null>(
		sent,
		sent ? "Account deletion email sent" : "Error sending account deletion email",
		sent ? null : "Something went wrong sending the email. Please try again.",
	);
});
