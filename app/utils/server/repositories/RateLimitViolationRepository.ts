import { getDb } from "~~/shared/db";
import { rateLimitViolations } from "~~/shared/db/schema";
import type { IRateLimitViolationRepository } from "./interfaces/IRateLimitViolationRepository";
import type { RateLimitViolation } from "~~/shared/types/repository/RateLimitViolation";

export class RateLimitViolationRepository implements IRateLimitViolationRepository {

    async recordViolation(violation: Omit<RateLimitViolation, "id">): Promise<boolean> {
        await getDb()
            .insert(rateLimitViolations)
            .values(violation);

        return true;
    }
}
