import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {

    const { email, turnstileToken } = await readBody(event);

    if (!email) {
        return new ActionResult<null>(false, "Email is required", null);
    }

    if (!turnstileToken) {
        return new ActionResult<null>(false, "Turnstile token is required", null);
    }

    const turnstile = await verifyTurnstileToken(turnstileToken);

    if (!turnstile) {
        return new ActionResult<null>(false, "Invalid turnstile token", null);
    }

    const emailService = event.context.container.resolve("emailService");

    const success = await emailService.sendPasswordResetEmail(email);

    return new ActionResult<null>(
        success,
        success ? "Password reset email sent" : "Could not send password reset email",
        null,
    );
});
