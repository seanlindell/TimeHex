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
            "This server has no email provider configured, so password reset emails can't be sent.",
        );
    }

    if (!user.emailVerified) {
        return new ActionResult<string>(false, "Email not verified", "Your email address is not verified.");
    }

    const rateLimitService = event.context.container.resolve("rateLimitService");
    const limit = await rateLimitService.consume("passwordResetEmail", String(user.id), getRequestIP(event, { xForwardedFor: true }));
    if (!limit.Allowed) {
        return new ActionResult<string>(false, "Rate limit exceeded (passwordResetEmail)", "Too many requests. Please wait a while before trying again.");
    }

    const passwordResetService = event.context.container.resolve("passwordResetService");

    const sent = await passwordResetService.sendPasswordResetEmail(user.email);

    return new ActionResult<string | null>(
        sent,
        sent ? "Password reset email sent" : "Error sending password reset email",
        sent ? null : "Something went wrong sending the email. Please try again.",
    );
});
