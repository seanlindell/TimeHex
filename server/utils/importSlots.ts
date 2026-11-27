import type { H3Event } from "h3";
import { createError, setResponseHeader } from "h3";

/**
 * Toggl imports this process runs at once. Each one may hold a 32 MiB body,
 * tens of MiB of parsed rows and a database connection, and the hourly rate
 * limit alone would let one account start sixty together.
 */
export const MAX_IMPORTS_IN_FLIGHT = 2;

let inFlight = 0;

/** Runs an import request in one of the process's slots, or refuses it with a retryable 503 before its body is read. */
export async function withImportSlot<T>(event: H3Event, work: () => Promise<T>): Promise<T> {
    if (inFlight >= MAX_IMPORTS_IN_FLIGHT) {
        setResponseHeader(event, "Retry-After", 30);
        throw createError({ statusCode: 503, statusMessage: "Other imports are running; try again in a minute" });
    }
    inFlight++;
    let released = false;
    const release = () => {
        if (released) return;
        released = true;
        inFlight--;
    };
    // An upload that disconnects can leave its body read waiting forever, so
    // the slot is also given back when the connection closes.
    event.node.res.once("close", release);
    try { return await work(); }
    finally {
        event.node.res.off("close", release);
        release();
    }
}
