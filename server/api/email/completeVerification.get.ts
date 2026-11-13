import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const { token } = getQuery(event);

    const emailService = resolve(event, "emailService");

    const result = await emailService.completeVerification(typeof token === "string" ? token : null);

    return new ActionResult<null>(result.Success, result.Message, null);
});
