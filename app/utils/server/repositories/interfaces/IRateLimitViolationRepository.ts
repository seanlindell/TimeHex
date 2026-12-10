import type { RateLimitKeyType, RateLimitViolation } from "~~/shared/types/repository/RateLimitViolation";

/**
 * The identity of one aggregated violation row, plus the details of the
 * rejection that is being folded into it. `attempts` is owned by the
 * repository, so callers never supply or increment it.
 */
export type RecordViolationInput = Omit<RateLimitViolation, "id" | "attempts">;

export interface IRateLimitViolationRepository {

    /**
     * Fold one rejected request into the log: insert a row for
     * (action, key, window_start), or bump the existing one's `attempts` and
     * refresh its `source_ip`/`occurred_at`. Callers treat this as
     * best-effort — the log exists to reveal patterns, never to gate a request.
     */
    recordViolation(violation: RecordViolationInput): Promise<boolean>;

    /**
     * Delete every row, in any action and window, whose key is one of these
     * (key type, key) pairs. Returns how many rows went.
     */
    deleteViolationsByKeys(keys: { keyType: RateLimitKeyType; key: string }[]): Promise<number>;
}
