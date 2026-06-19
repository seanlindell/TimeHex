import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const { token, password, retypePassword, turnstileToken } = await readBody(event);

    const turnstileResponse = await verifyTurnstileToken(turnstileToken);

    if (turnstileResponse.success === false) {
        return new ActionResult<null>(false, "Invalid Cloudflare Turnstile Attempt", null);
    }

    if (!token) {
        return new ActionResult<null>(false, "Token not provided", null);
    }

    if (!password) {
        return new ActionResult<null>(false, "Password not provided", null);
    }

    if (!retypePassword) {
        return new ActionResult<null>(false, "Retype password not provided", null);
    }

    if (password !== retypePassword) {
        return new ActionResult<null>(false, "Passwords do not match", null);
    }

    const passwordResetService = event.context.container.resolve("passwordResetService");

    const result = await passwordResetService.completePasswordReset(token, await hashPassword(password));

    return new ActionResult<null>(result.Success, result.Message, null);
});
