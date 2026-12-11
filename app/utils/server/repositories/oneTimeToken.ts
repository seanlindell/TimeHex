import { createHash } from "node:crypto";

/**
 * What the token tables store for a one-time link token: its SHA-256 digest in
 * hex, never the token itself (#286, SEC-14), the way API keys are stored. A
 * copy of the database or a backup then holds no link anyone could follow.
 * The token is a random UUID, so a plain digest needs no salt or stretching.
 *
 * Migration 0035 rewrote the rows already in the tables with the same digest
 * (PostgreSQL's `sha256` over the UTF-8 text), so links sent before it keep
 * working until they expire. Repositories hash at their boundary: services
 * pass and email the token itself and never see the digest.
 */
export function hashOneTimeToken(token: string): string {
    return createHash("sha256").update(token, "utf8").digest("hex");
}
