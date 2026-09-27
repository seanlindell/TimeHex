import { ActionResult } from "~~/shared/types/view/ActionResult";

/**
 * Where the billing provider posts subscription events. Public by design —
 * the `Paddle-Signature` header is the authorization, and the service checks
 * it against the raw bytes of the body before reading anything else.
 *
 * Paddle retries any non-200 answer (60 times over three days for a live
 * account), so a delivery that changes nothing still gets a 200, and only a
 * delivery that cannot be trusted or read gets a 4xx.
 */
export default defineEventHandler(async (event) => {
    if (!isBillingConfigured()) {
        throw createError({ statusCode: 404, statusMessage: "Billing is not configured on this instance" });
    }

    const rawBody = (await readRawBody(event, "utf8")) ?? "";
    const billingService = event.context.container.resolve("billingService");
    const outcome = await billingService.handleWebhook(rawBody, getHeader(event, "paddle-signature"));

    if (outcome.Status === "rejected") {
        throw createError({
            statusCode: outcome.Code === "signature" ? 401 : outcome.Code === "malformed" ? 400 : 404,
            statusMessage: outcome.Reason,
        });
    }

    return new ActionResult<null>(
        outcome.Status === "applied",
        outcome.Status === "applied" ? `Applied ${outcome.EventType}` : outcome.Reason,
        null,
    );
});
