import type { RateLimitViolation } from "~~/shared/types/repository/RateLimitViolation";

export interface IRateLimitViolationRepository {

    /**
     * Append one rejected request to the violation log. Callers treat this as
     * best-effort: the log exists to reveal patterns, never to gate a request.
     */
    recordViolation(violation: Omit<RateLimitViolation, "id">): Promise<boolean>;
}
