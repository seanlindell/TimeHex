import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    if (!user.emailVerified) {
        return new ActionResult<null>(false, "Email not verified", null);
    }

    const rateLimitService = event.context.container.resolve("rateLimitService");
    const limit = await rateLimitService.consume("passwordResetEmail", String(user.id));
    if (!limit.Allowed) {
        return new ActionResult<null>(false, "Too many requests. Please wait a while before trying again.", null);
    }

    const emailService = event.context.container.resolve("emailService");

    const sent = await emailService.sendPasswordResetEmail(user.email);

    return new ActionResult<null>(
        sent,
        sent ? "Verification email sent" : "Error sending email",
        null,
    );
});
