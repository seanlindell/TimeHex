import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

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

	const rateLimitService = event.context.container.resolve("rateLimitService");
	const limit = await rateLimitService.consume("accountDeletionEmail", String(user.id), getRequestIP(event, { xForwardedFor: true }));
	if (!limit.Allowed) {
		return new ActionResult<string>(false, "Rate limit exceeded (accountDeletionEmail)", "Too many requests. Please wait a while before trying again.");
	}

	const emailService = event.context.container.resolve("emailService");

	const sent = await emailService.sendAccountDeletionEmail(user.id);

	return new ActionResult<string | null>(
		sent,
		sent ? "Account deletion email sent" : "Error sending account deletion email",
		sent ? null : "Something went wrong sending the email. Please try again.",
	);
});
