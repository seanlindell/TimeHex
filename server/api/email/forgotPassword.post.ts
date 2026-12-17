import { logServerError } from "~~/shared/server/errorLog";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { emailError, normalizeEmail } from "~~/shared/utils/email";
import { readJsonObject } from "~~/server/utils/readJsonObject";

// User-facing copy lives in the ResponseObject; Message stays developer/debug
// focused. Errors are deliberately generic so the response can't be used to
// enumerate which emails have accounts.
const RATE_LIMITED_MESSAGE = "Too many requests. Please wait a while before trying again.";

export default defineEventHandler(async (event) => {

    const body = await readJsonObject(event);
    const { email, turnstileToken } = body ?? {};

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

    const rateLimitService = resolve(event, "rateLimitService");

    // Throttle per source IP (mass enumeration) and per target email (inbox
    // spam). Both are checked before the account lookup so the response is
    // identical whether or not the account exists. The IP limit also comes
    // before the Turnstile round trip, as on signup and completeResetPassword,
    // so a flood can't be turned into outbound requests to Cloudflare (#286,
    // SEC2-4).
    const ip = getClientIp(event);
    const ipLimit = await rateLimitService.consume("forgotPasswordIp", ip);
    if (!ipLimit.Allowed) {
        return new ActionResult<string>(false, "Rate limit exceeded (forgotPasswordIp)", RATE_LIMITED_MESSAGE);
    }

    // Both checks are skipped when Turnstile is not configured, so the form
    // stays usable on an instance without Cloudflare keys.
    if (isTurnstileConfigured(event) && !turnstileToken) {
        return new ActionResult<string>(false, "Turnstile token is required", "Please complete the verification challenge.");
    }

    if (!(await verifyTurnstileIfConfigured(turnstileToken, event))) {
        return new ActionResult<string>(false, "Invalid turnstile token", "Verification failed. Please try again.");
    }

    // Per email and address, then a looser per-email backstop, so a stranger
    // spending one address's budget leaves the owner's own reset email
    // possible (#286, SEC-13).
    const emailIpLimit = await rateLimitService.consume("forgotPasswordEmailIp", normalizedEmail, ip);
    if (!emailIpLimit.Allowed) {
        return new ActionResult<string>(false, "Rate limit exceeded (forgotPasswordEmailIp)", RATE_LIMITED_MESSAGE);
    }

    const emailLimit = await rateLimitService.consume("forgotPasswordEmail", normalizedEmail, ip);
    if (!emailLimit.Allowed) {
        return new ActionResult<string>(false, "Rate limit exceeded (forgotPasswordEmail)", RATE_LIMITED_MESSAGE);
    }

    const passwordResetService = resolve(event, "passwordResetService");

    // Send the reset email when the account exists (verified or not, #287),
    // but ignore
    // the result: the response must not reveal whether that was the case. The
    // success UX (a generic confirmation) is handled by the /forgotpasswordsent
    // page the client navigates to, so no user-facing copy is needed here.
    // Not awaited: the mail provider's round trip happens only for a real
    // account, so waiting for it would tell the two apart by
    // response time (#286, SEC-8). The service logs its own failures.
    void passwordResetService.sendPasswordResetEmail(normalizedEmail).catch((error: unknown) => {
        logServerError("forgotPassword: sending the reset email failed", error, event);
    });

    return new ActionResult<string | null>(true, "Password reset request processed", null);
});
