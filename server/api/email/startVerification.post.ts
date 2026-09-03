import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

// User-facing copy lives in the ResponseObject; Message stays developer/debug
// focused.
export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    if (!isEmailDeliveryConfigured()) {
        return new ActionResult<string>(
            false,
            "Email delivery is not configured (RESEND_API_KEY)",
            "This server has no email provider configured, so verification emails can't be sent.",
        );
    }

    const rateLimitService = event.context.container.resolve("rateLimitService");
    const limit = await rateLimitService.consume("verificationEmail", String(user.id), getRequestIP(event, { xForwardedFor: true }));
    if (!limit.Allowed) {
        return new ActionResult<string>(false, "Rate limit exceeded (verificationEmail)", "Too many requests. Please wait a while before trying again.");
    }

    const emailService = event.context.container.resolve("emailService");

    const sent = await emailService.sendVerificationEmail(user.id, user.email);

    return new ActionResult<string | null>(
        sent,
        sent ? "Verification email sent" : "Error sending verification email",
        sent ? null : "Something went wrong sending the email. Please try again.",
    );
});
