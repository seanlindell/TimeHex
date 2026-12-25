import { and, eq, or, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { rateLimitViolations } from "~~/shared/db/schema";
import type {
    IRateLimitViolationRepository,
    RecordViolationInput,
} from "./interfaces/IRateLimitViolationRepository";
import type { RateLimitKeyType } from "~~/shared/types/repository/RateLimitViolation";

export class RateLimitViolationRepository implements IRateLimitViolationRepository {

    async recordViolation(violation: RecordViolationInput): Promise<boolean> {
        // One statement, so concurrent rejections against the same key can't
        // race each other into duplicate rows or a lost increment. The unique
        // index on (action, key, window_start) is what makes it an upsert, and
        // is what keeps the table bounded no matter how long a flood runs.
        await getDb()
            .insert(rateLimitViolations)
            .values(violation)
            .onConflictDoUpdate({
                target: [
                    rateLimitViolations.action,
                    rateLimitViolations.key,
                    rateLimitViolations.window_start,
                ],
                set: {
                    attempts: sql`${rateLimitViolations.attempts} + 1`,
                    first_seen_at: sql`least(${rateLimitViolations.first_seen_at}, excluded.first_seen_at)`,
                    occurred_at: sql`greatest(${rateLimitViolations.occurred_at}, excluded.occurred_at)`,
                    // For equal timestamps keep the last arriving address.
                    source_ip: sql`case when excluded.occurred_at >= ${rateLimitViolations.occurred_at}
                        then excluded.source_ip else ${rateLimitViolations.source_ip} end`,
                },
            });

        return true;
    }

    async deleteViolationsByKeys(keys: { keyType: RateLimitKeyType; key: string }[]): Promise<number> {
        if (keys.length === 0) return 0;

        const deleted = await getDb()
            .delete(rateLimitViolations)
            .where(or(...keys.map(({ keyType, key }) => and(
                eq(rateLimitViolations.key_type, keyType),
                eq(rateLimitViolations.key, key),
            ))))
            .returning({ id: rateLimitViolations.id });

        return deleted.length;
    }
}
