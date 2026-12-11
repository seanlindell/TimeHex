import type { H3Event } from "h3";
import { createError, setResponseHeader } from "h3";

/**
 * Toggl imports this process runs at once. Each one may hold a 32 MiB body,
 * tens of MiB of parsed rows and a database connection, and the hourly rate
 * limit alone would let one account start sixty together.
 */
export const MAX_IMPORTS_IN_FLIGHT = 2;

let inFlight = 0;

/**
 * Accounts with an import running. One account holds at most one slot, so it
 * cannot keep every other account's imports at 503 by posting back to back
 * (#286, SEC-16).
 */
const accountsImporting = new Set<number>();

/**
 * Runs an import request in one of the process's slots, or refuses it with a
 * retryable error before its body is read: 409 while the same account already
 * has one running, 503 while every slot is taken.
 *
 * The slot is held until the work settles, not until the connection closes:
 * a client that disconnects does not stop a parse or a commit already under
 * way, so freeing its slot then let more imports run than the cap allows
 * (#286, SEC-16). The one wait that a disconnect could leave hanging, the
 * body read, fails when the connection closes (`readImportInput`).
 */
export async function withImportSlot<T>(event: H3Event, userId: number, work: () => Promise<T>): Promise<T> {
    if (accountsImporting.has(userId)) {
        setResponseHeader(event, "Retry-After", 30);
        throw createError({ statusCode: 409, statusMessage: "Another import from this account is still running; try again when it finishes" });
    }
    if (inFlight >= MAX_IMPORTS_IN_FLIGHT) {
        setResponseHeader(event, "Retry-After", 30);
        throw createError({ statusCode: 503, statusMessage: "Other imports are running; try again in a minute" });
    }
    inFlight++;
    accountsImporting.add(userId);
    try {
        return await work();
    } finally {
        inFlight--;
        accountsImporting.delete(userId);
    }
}
