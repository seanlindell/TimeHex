import type { H3Event } from "h3";
import { createError, getHeader, readRawBody, setResponseHeader } from "h3";
import type { ImportInput } from "~~/shared/types/view/ImportView";

/**
 * The import request's JSON body, after its rate limit. The size cap
 * (`IMPORT_MAX_BODY_BYTES` in `bodyLimit.ts`) is enforced by the body-limit
 * middleware, which reads the body only when this asks for it.
 */
export async function readImportInput(event: H3Event, userId: number): Promise<ImportInput> {
    const limit = await resolve(event, "rateLimitService").consume("dataImport", String(userId), getClientIp(event));
    if (!limit.Allowed) {
        setResponseHeader(event, "Retry-After", limit.RetryAfterSeconds);
        throw createError({ statusCode: 429, statusMessage: "Too many import requests; try again later" });
    }
    if (!/^application\/json\s*(;|$)/i.test(getHeader(event, "content-type") ?? "")) throw createError({ statusCode: 415, statusMessage: "Send application/json" });
    const body = await readRawBody(event, "utf8");
    try { return JSON.parse(body ?? "") as ImportInput; }
    catch { throw createError({ statusCode: 400, statusMessage: "Invalid JSON import request" }); }
}
