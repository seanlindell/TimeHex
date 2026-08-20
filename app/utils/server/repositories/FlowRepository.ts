import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { timeFlows, timeBuckets } from "~~/shared/db/schema";
import type { IFlowRepository, FlowWithBucket } from "./interfaces/IFlowRepository";
import type { Flow } from "~~/shared/types/repository/Flow";

/**
 * Namespace for the per-user flow-transition advisory lock. PostgreSQL keys the
 * two-argument advisory lock functions on (namespace, id), so this constant
 * only has to be different from every other two-argument advisory lock in the
 * app, and the same in every instance for the lock to mean anything. It shares
 * nothing with the migration lock in `shared/db/migrate.ts`, which uses the
 * one-argument form and a separate lock space.
 */
const FLOW_TRANSITION_LOCK_NAMESPACE = 5813;

export class FlowRepository implements IFlowRepository {

    async lockUserFlows(userId: number): Promise<void> {
        // Explicitly cast, because the one-argument `pg_advisory_xact_lock`
        // takes a bigint and the two-argument one a pair of ints: leaving the
        // parameters untyped makes the overload resolution depend on how the
        // driver describes them.
        await getDb().execute(
            sql`select pg_advisory_xact_lock(${FLOW_TRANSITION_LOCK_NAMESPACE}::int, ${userId}::int)`,
        );
    }

    async getCurrentFlow(userId: number): Promise<Flow | null> {
        const flows = await getDb()
            .select()
            .from(timeFlows)
            .where(eq(timeFlows.user_id, userId))
            .limit(1);

        return flows.length > 0 ? flows[0]! : null;
    }

    async getCurrentFlowWithBucket(userId: number): Promise<FlowWithBucket | null> {
        const rows = await getDb()
            .select()
            .from(timeFlows)
            .where(eq(timeFlows.user_id, userId))
            .leftJoin(timeBuckets, eq(timeFlows.time_bucket_id, timeBuckets.id))
            .limit(1);

        if (rows.length < 1) return null;

        return {
            flow: rows[0]!.time_flows,
            bucket: rows[0]!.time_buckets,
        };
    }

    async createFlow(flow: Omit<Flow, "id">): Promise<number | null> {
        // Losing the race returns no row instead of raising a unique violation,
        // so the caller can report a conflict rather than a 500. Callers take
        // `lockUserFlows` first, so this is the backstop and not the mechanism.
        const inserted = await getDb()
            .insert(timeFlows)
            .values(flow)
            .onConflictDoNothing({ target: timeFlows.user_id })
            .returning({ id: timeFlows.id });

        return inserted.length > 0 ? inserted[0]!.id : null;
    }

    async updateFlow(
        flowId: number,
        fields: Partial<Pick<Flow, "description" | "start_time" | "time_bucket_id">>,
    ): Promise<boolean> {
        await getDb()
            .update(timeFlows)
            .set(fields)
            .where(eq(timeFlows.id, flowId));

        return true;
    }

    async updateCurrentFlow(
        userId: number,
        fields: { description: string | null; start_time?: number; time_bucket_id: number },
    ): Promise<number | null> {
        const updated = await getDb()
            .update(timeFlows)
            .set({
                description: fields.description,
                time_bucket_id: fields.time_bucket_id,
                ...(fields.start_time !== undefined ? { start_time: fields.start_time } : {}),
            })
            .where(eq(timeFlows.user_id, userId))
            .returning({ id: timeFlows.id });

        return updated.length > 0 ? updated[0]!.id : null;
    }

    async deleteCurrentFlow(userId: number): Promise<boolean> {
        await getDb()
            .delete(timeFlows)
            .where(eq(timeFlows.user_id, userId));

        return true;
    }
}
