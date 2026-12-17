import { passwordError } from "~~/shared/utils/password";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const { token, password, retypePassword, turnstileToken } = await readBody(event);

    // Reset tokens are UUIDs, so guessing one is not the threat; this just
    // bounds the work a flood can cause. Consumed before the Turnstile
    // round-trip so it also caps outbound requests to Cloudflare.
    const rateLimitService = resolve(event, "rateLimitService");

    const ip = getClientIp(event);
    const ipLimit = await rateLimitService.consume("completeResetPasswordIp", ip);
    if (!ipLimit.Allowed) {
        return new ActionResult<null>(false, "Rate limit exceeded (completeResetPasswordIp)", null);
    }

    // Passes when Turnstile is not configured on this instance.
    if (!(await verifyTurnstileIfConfigured(turnstileToken, event))) {
        return new ActionResult<null>(false, "Invalid Cloudflare Turnstile Attempt", null);
    }

    if (typeof token !== "string" || token.length === 0) {
        return new ActionResult<null>(false, "Token not provided", null);
    }

    const passwordValidationError = passwordError(password);
    if (passwordValidationError != null) {
        return new ActionResult<null>(false, passwordValidationError, null);
    }

    if (!retypePassword) {
        return new ActionResult<null>(false, "Retype password not provided", null);
    }

    if (password !== retypePassword) {
        return new ActionResult<null>(false, "Passwords do not match", null);
    }

    const passwordResetService = resolve(event, "passwordResetService");

    const result = await passwordResetService.completePasswordReset(token, await hashPassword(password));

    return new ActionResult<null>(result.Success, result.Message, null);
});
