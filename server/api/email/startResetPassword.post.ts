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

    // The account as stored now, not the session cookie's copy: the cookie
    // keeps the address and verification it was sealed with at sign-in, so
    // it can still say "unverified" after the link was followed, or name an
    // address the account has since moved away from (DAT-3, ACC-2).
    const account = await resolve(event, "userService").getUserById(user.id);
    if (account == null) {
        return new ActionResult<string>(false, "Account not found", "Something went wrong sending the email. Please try again.");
    }

    if (!account.EmailVerified) {
        return new ActionResult<string>(false, "Email not verified", "Your email address is not verified.");
    }

    const rateLimitService = resolve(event, "rateLimitService");
    const limit = await rateLimitService.consume("passwordResetEmail", String(user.id), getClientIp(event));
    if (!limit.Allowed) {
        return new ActionResult<string>(false, "Rate limit exceeded (passwordResetEmail)", "Too many requests. Please wait a while before trying again.");
    }

    const passwordResetService = resolve(event, "passwordResetService");

    // Bound to the authenticated user ID so legacy case collisions cannot
    // resolve to a different account through an email lookup.
    const sent = await passwordResetService.sendPasswordResetEmailForUser(account.Id);

    return new ActionResult<string | null>(
        sent,
        sent ? "Password reset email sent" : "Error sending password reset email",
        sent ? null : "Something went wrong sending the email. Please try again.",
    );
});
