import { ActionResult } from "~~/shared/types/view/ActionResult";

// Returned regardless of whether the account exists / is verified, so the
// response can't be used to enumerate which emails have accounts.
const GENERIC_MESSAGE = "If an account exists for this email, a password reset link has been sent.";
const RATE_LIMITED_MESSAGE = "Too many requests. Please wait a while before trying again.";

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

    const rateLimitService = event.context.container.resolve("rateLimitService");

    // Throttle per source IP (mass enumeration) and per target email (inbox
    // spam). Both are checked before the account lookup so the response is
    // identical whether or not the account exists.
    const ip = getRequestIP(event, { xForwardedFor: true }) ?? "unknown";
    const ipLimit = await rateLimitService.consume("forgotPasswordIp", ip);
    if (!ipLimit.Allowed) {
        return new ActionResult<null>(false, RATE_LIMITED_MESSAGE, null);
    }

    const emailKey = String(email).trim().toLowerCase();
    const emailLimit = await rateLimitService.consume("forgotPasswordEmail", emailKey);
    if (!emailLimit.Allowed) {
        return new ActionResult<null>(false, RATE_LIMITED_MESSAGE, null);
    }

    const emailService = event.context.container.resolve("emailService");

    // Send the reset email when the account exists and is verified, but ignore
    // the result: the response must not reveal whether that was the case.
    await emailService.sendPasswordResetEmail(email);

    return new ActionResult<null>(true, GENERIC_MESSAGE, null);
});
