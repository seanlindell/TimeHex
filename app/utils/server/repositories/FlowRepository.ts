import { eq } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { timeFlows, timeBuckets } from "~~/shared/db/schema";
import { FlowAlreadyRunningError, type IFlowRepository, type FlowWithBucket } from "./interfaces/IFlowRepository";
import type { Flow } from "~~/shared/types/repository/Flow";
import { isUniqueViolation } from "./isUniqueViolation";

export class FlowRepository implements IFlowRepository {

    async getCurrentFlow(userId: number): Promise<Flow | null> {
        const flows = await getDb()
            .select()
            .from(timeFlows)
            .where(eq(timeFlows.user_id, userId));

        return flows.length > 0 ? flows[0]! : null;
    }

    async getCurrentFlowForUpdate(userId: number): Promise<Flow | null> {
        const flows = await getDb()
            .select()
            .from(timeFlows)
            .where(eq(timeFlows.user_id, userId))
            .for("update");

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

    async createFlow(flow: Omit<Flow, "id">): Promise<number> {
        try {
            const inserted = await getDb()
                .insert(timeFlows)
                .values(flow)
                .returning({ id: timeFlows.id });

            return inserted[0]!.id;
        } catch (error) {
            // The unique constraint on `user_id` is the only guard for two
            // starts racing with no flow row to lock. Report that as the
            // conflict it is; anything else is a real failure.
            if (isUniqueViolation(error)) {
                throw new FlowAlreadyRunningError({ cause: error });
            }

            throw error;
        }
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
