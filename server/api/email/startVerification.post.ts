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

    const rateLimitService = resolve(event, "rateLimitService");
    const limit = await rateLimitService.consume("verificationEmail", String(user.id), getClientIp(event));
    if (!limit.Allowed) {
        return new ActionResult<string>(false, "Rate limit exceeded (verificationEmail)", "Too many requests. Please wait a while before trying again.");
    }

    const emailService = resolve(event, "emailService");

    // The address stored now, not the session cookie's copy, which may name
    // one the account has since moved away from.
    const account = await resolve(event, "userService").getUserById(user.id);
    if (account == null) {
        return new ActionResult<string>(false, "Account not found", "Something went wrong sending the email. Please try again.");
    }

    if (account.EmailVerified) {
        return new ActionResult<string>(false, "Email already verified", "Your email address is already verified.");
    }

    const sent = await emailService.sendVerificationEmail(user.id, account.Email);

    return new ActionResult<string | null>(
        sent,
        sent ? "Verification email sent" : "Error sending verification email",
        sent ? null : "Something went wrong sending the email. Please try again.",
    );
});
