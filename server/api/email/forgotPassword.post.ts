import { ActionResult } from "~~/shared/types/view/ActionResult";
import { emailError, normalizeEmail } from "~~/shared/utils/email";

// User-facing copy lives in the ResponseObject; Message stays developer/debug
// focused. Errors are deliberately generic so the response can't be used to
// enumerate which emails have accounts.
const RATE_LIMITED_MESSAGE = "Too many requests. Please wait a while before trying again.";

export default defineEventHandler(async (event) => {

    const { email, turnstileToken } = (await readBody(event)) ?? {};

    const emailValidationError = emailError(email);
    if (emailValidationError != null) {
        return new ActionResult<string>(
            false,
            emailValidationError,
            emailValidationError === "Email is required"
                ? "Please enter your email address."
                : `${emailValidationError}.`,
        );
    }
    const normalizedEmail = normalizeEmail(email);

    // Not account-specific, so saying so leaks nothing: without an email
    // provider there is no reset flow to run at all.
    if (!isEmailDeliveryConfigured()) {
        return new ActionResult<string>(
            false,
            "Email delivery is not configured (RESEND_API_KEY)",
            "Password reset is unavailable on this server because email delivery is not configured.",
        );
    }

    // Both checks are skipped when Turnstile is not configured, so the form
    // stays usable on an instance without Cloudflare keys.
    if (isTurnstileConfigured(event) && !turnstileToken) {
        return new ActionResult<string>(false, "Turnstile token is required", "Please complete the verification challenge.");
    }

    if (!(await verifyTurnstileIfConfigured(turnstileToken, event))) {
        return new ActionResult<string>(false, "Invalid turnstile token", "Verification failed. Please try again.");
    }

    const rateLimitService = resolve(event, "rateLimitService");

    // Throttle per source IP (mass enumeration) and per target email (inbox
    // spam). Both are checked before the account lookup so the response is
    // identical whether or not the account exists.
    const ip = getClientIp(event);
    const ipLimit = await rateLimitService.consume("forgotPasswordIp", ip);
    if (!ipLimit.Allowed) {
        return new ActionResult<string>(false, "Rate limit exceeded (forgotPasswordIp)", RATE_LIMITED_MESSAGE);
    }

    const emailLimit = await rateLimitService.consume("forgotPasswordEmail", normalizedEmail, ip);
    if (!emailLimit.Allowed) {
        return new ActionResult<string>(false, "Rate limit exceeded (forgotPasswordEmail)", RATE_LIMITED_MESSAGE);
    }

    const passwordResetService = resolve(event, "passwordResetService");

    // Send the reset email when the account exists and is verified, but ignore
    // the result: the response must not reveal whether that was the case. The
    // success UX (a generic confirmation) is handled by the /forgotpasswordsent
    // page the client navigates to, so no user-facing copy is needed here.
    await passwordResetService.sendPasswordResetEmail(normalizedEmail);

    return new ActionResult<string | null>(true, "Password reset request processed", null);
});
