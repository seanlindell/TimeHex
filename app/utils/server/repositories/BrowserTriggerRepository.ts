import { and, asc, count, eq, max, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { browserTriggers } from "~~/shared/db/schema";
import type { BrowserTriggerUpdate, IBrowserTriggerRepository } from "./interfaces/IBrowserTriggerRepository";
import type { BrowserTrigger } from "~~/shared/types/repository/BrowserTrigger";

export class BrowserTriggerRepository implements IBrowserTriggerRepository {

    async lockUserTriggers(userId: number): Promise<void> {
        // Transaction-scoped, namespaced lock ("BTRG" = 0x42545247): a create's
        // count-then-insert and a reorder's read-then-write see every other
        // write to the account's triggers either before or after them.
        await getDb().execute(sql`SELECT pg_advisory_xact_lock(1112822343, ${userId})`);
    }

    async getTriggersByUserId(userId: number): Promise<BrowserTrigger[]> {
        return await getDb()
            .select()
            .from(browserTriggers)
            .where(eq(browserTriggers.user_id, userId))
            .orderBy(asc(browserTriggers.position), asc(browserTriggers.id));
    }

    async getTrigger(userId: number, uuid: string): Promise<BrowserTrigger | null> {
        const rows = await getDb()
            .select()
            .from(browserTriggers)
            .where(and(eq(browserTriggers.user_id, userId), eq(browserTriggers.uuid, uuid)));

        return rows[0] ?? null;
    }

    async countTriggersByUserId(userId: number): Promise<number> {
        const rows = await getDb()
            .select({ count: count() })
            .from(browserTriggers)
            .where(eq(browserTriggers.user_id, userId));

        return rows[0]?.count ?? 0;
    }

    async getMaxPosition(userId: number): Promise<number | null> {
        const rows = await getDb()
            .select({ position: max(browserTriggers.position) })
            .from(browserTriggers)
            .where(eq(browserTriggers.user_id, userId));

        return rows[0]?.position ?? null;
    }

    async insertTrigger(trigger: Omit<BrowserTrigger, "id">): Promise<BrowserTrigger> {
        const rows = await getDb()
            .insert(browserTriggers)
            .values(trigger)
            .returning();

        return rows[0]!;
    }

    async updateTrigger(userId: number, uuid: string, update: BrowserTriggerUpdate): Promise<BrowserTrigger | null> {
        const rows = await getDb()
            .update(browserTriggers)
            .set(update)
            .where(and(eq(browserTriggers.user_id, userId), eq(browserTriggers.uuid, uuid)))
            .returning();

        return rows[0] ?? null;
    }

    async deleteTrigger(userId: number, uuid: string): Promise<boolean> {
        const rows = await getDb()
            .delete(browserTriggers)
            .where(and(eq(browserTriggers.user_id, userId), eq(browserTriggers.uuid, uuid)))
            .returning({ id: browserTriggers.id });

        return rows.length > 0;
    }

    async setPosition(userId: number, uuid: string, position: number): Promise<void> {
        await getDb()
            .update(browserTriggers)
            .set({ position })
            .where(and(eq(browserTriggers.user_id, userId), eq(browserTriggers.uuid, uuid)));
    }

    async deleteTriggersByUserId(userId: number): Promise<void> {
        await getDb()
            .delete(browserTriggers)
            .where(eq(browserTriggers.user_id, userId));
    }
}
