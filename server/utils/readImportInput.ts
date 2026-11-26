import type { H3Event } from "h3";
import { createError, getHeader, setResponseHeader } from "h3";
import type { ImportInput } from "~~/shared/types/view/ImportView";

// JSON can escape quotes/newlines in a 16 MiB CSV. Bound actual bytes too, even without Content-Length.
const MAX_REQUEST_BYTES = 32 * 1024 * 1024;
export async function readImportInput(event: H3Event, userId: number): Promise<ImportInput> {
    const limit = await resolve(event, "rateLimitService").consume("dataImport", String(userId), getClientIp(event));
    if (!limit.Allowed) {
        setResponseHeader(event, "Retry-After", limit.RetryAfterSeconds);
        throw createError({ statusCode: 429, statusMessage: "Too many import requests; try again later" });
    }
    if (!getHeader(event, "content-type")?.startsWith("application/json")) throw createError({ statusCode: 415, statusMessage: "Send application/json" });
    const tooLarge = () => createError({ statusCode: 413, statusMessage: "Import request exceeds 32 MiB" });
    if (Number(getHeader(event, "content-length")) > MAX_REQUEST_BYTES) throw tooLarge();
    const parts: Buffer[] = [];
    let length = 0;
    for await (const chunk of event.node.req) {
        const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        length += part.length;
        if (length > MAX_REQUEST_BYTES) throw tooLarge();
        parts.push(part);
    }
    try { return JSON.parse(Buffer.concat(parts).toString("utf8")) as ImportInput; }
    catch { throw createError({ statusCode: 400, statusMessage: "Invalid JSON import request" }); }
}
