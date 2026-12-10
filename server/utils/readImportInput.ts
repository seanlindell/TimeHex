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
    const body = await readBodyUnlessDisconnected(event);
    try { return JSON.parse(body ?? "") as ImportInput; }
    catch { throw createError({ statusCode: 400, statusMessage: "Invalid JSON import request" }); }
}

/**
 * The raw body, or a 400 once the connection closes before it has all
 * arrived. The import slot is held until the request's work settles
 * (`withImportSlot`), so a read that could wait on a gone client forever must
 * not be part of that work.
 */
async function readBodyUnlessDisconnected(event: H3Event): Promise<string | undefined> {
    const req = event.node.req;
    const interrupted = () => createError({ statusCode: 400, statusMessage: "The import upload was interrupted" });
    if (req.destroyed && !req.complete) throw interrupted();
    let onClose: (() => void) | undefined;
    const closed = new Promise<never>((_resolve, reject) => {
        onClose = () => {
            if (!req.complete) reject(interrupted());
        };
        req.once("close", onClose);
    });
    try {
        return await Promise.race([readRawBody(event, "utf8"), closed]);
    } finally {
        req.off("close", onClose!);
    }
}
