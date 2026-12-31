import { eq, and, inArray, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { dayRecords, dayRecordGoalInstances, timeGoals, timeGoalOverrides, timeGoalPeriods } from "~~/shared/db/schema";
import type { IDayRecordRepository, DayRecordGoalInstanceWithGoal } from "./interfaces/IDayRecordRepository";
import type { DayRecord } from "~~/shared/types/repository/DayRecord";
import type { DayRecordGoalInstance } from "~~/shared/types/repository/DayRecordGoalInstance";

export class DayRecordRepository implements IDayRecordRepository {

    async lockUserCache(userId: number): Promise<void> {
        // Transaction-scoped, namespaced lock: publication and source writes use it.
        await getDb().execute(sql`SELECT pg_advisory_xact_lock(1145133394, ${userId})`);
    }

    async invalidateCache(userId: number, dates?: string[]): Promise<void> {
        if (dates?.length === 0) return;
        const parents = getDb().select({ id: dayRecords.id }).from(dayRecords).where(and(
            eq(dayRecords.user_id, userId), dates ? inArray(dayRecords.date, dates) : undefined,
        ));
        await getDb().delete(dayRecordGoalInstances).where(inArray(dayRecordGoalInstances.day_record_id, parents));
        await getDb().delete(dayRecords).where(and(
            eq(dayRecords.user_id, userId), dates ? inArray(dayRecords.date, dates) : undefined,
        ));
    }

    async getDayRecordsByDates(userId: number, dates: string[]): Promise<DayRecord[]> {
        return await getDb().select().from(dayRecords)
            .where(and(eq(dayRecords.user_id, userId), inArray(dayRecords.date, dates)));
    }

    async getDayRecordByDate(userId: number, date: string): Promise<DayRecord | null> {
        const result = await getDb()
            .select()
            .from(dayRecords)
            .where(
                and(
                    eq(dayRecords.user_id, userId),
                    eq(dayRecords.date, date),
                ),
            );

        return result.length > 0 ? result[0]! : null;
    }

    async createDayRecord(record: Omit<DayRecord, "id">): Promise<number> {
        const inserted = await getDb()
            .insert(dayRecords)
            .values(record)
            .returning({ id: dayRecords.id });

        return inserted[0]!.id;
    }

    async createDayRecords(records: Omit<DayRecord, "id">[]): Promise<Pick<DayRecord, "id" | "date">[]> {
        if (records.length === 0) return [];

        return await getDb()
            .insert(dayRecords)
            .values(records)
            .returning({ id: dayRecords.id, date: dayRecords.date });
    }

    async deleteDayRecord(dayRecordId: number, userId: number): Promise<boolean> {
        await getDb()
            .delete(dayRecords)
            .where(
                and(
                    eq(dayRecords.user_id, userId),
                    eq(dayRecords.id, dayRecordId),
                ),
            );

        return true;
    }

    async getDayRecordGoalInstancesWithGoal(dayRecordId: number): Promise<DayRecordGoalInstanceWithGoal[]> {
        return await this.getGoalInstancesForRecords([dayRecordId]);
    }

    async getGoalInstancesForRecords(ids: number[]) {
        if (ids.length === 0) return [];
        return await getDb()
            .select({
                day_record_id: dayRecordGoalInstances.day_record_id,
                goal_id: dayRecordGoalInstances.time_goal_id,
                name: timeGoals.name,
                code: timeGoals.code,
                color: timeGoals.color,
                weight: timeGoals.weight,
                min: dayRecordGoalInstances.cached_time_minimum,
                max: dayRecordGoalInstances.cached_time_maximum,
                duration: dayRecordGoalInstances.duration,
                override_id: timeGoalOverrides.id,
                override_reason: timeGoalOverrides.reason,
                period_start: timeGoalPeriods.start_time,
            })
            .from(dayRecordGoalInstances)
            .innerJoin(dayRecords, eq(dayRecordGoalInstances.day_record_id, dayRecords.id))
            .leftJoin(timeGoals, eq(dayRecordGoalInstances.time_goal_id, timeGoals.id))
            .leftJoin(
                timeGoalOverrides,
                and(
                    eq(timeGoalOverrides.time_goal_id, dayRecordGoalInstances.time_goal_id),
                    eq(timeGoalOverrides.date, dayRecords.date),
                ),
            )
            // Each goal row has exactly one period (creating/updating a goal makes a new
            // goal row + period), so this join is 1:1 and gives the added/updated day.
            .leftJoin(timeGoalPeriods, eq(timeGoalPeriods.time_goal_id, dayRecordGoalInstances.time_goal_id))
            .where(inArray(dayRecordGoalInstances.day_record_id, ids))
            .orderBy(dayRecordGoalInstances.id);
    }

    async createDayRecordGoalInstances(instances: Omit<DayRecordGoalInstance, "id">[]): Promise<boolean> {
        if (instances.length === 0) return true;

        // 6 bind parameters per row; chunk well below PostgreSQL's 65,535 bind limit.
        const CHUNK_SIZE = 5_000;
        for (let offset = 0; offset < instances.length; offset += CHUNK_SIZE) {
            await getDb()
                .insert(dayRecordGoalInstances)
                .values(instances.slice(offset, offset + CHUNK_SIZE));
        }

        return true;
    }

    async deleteDayRecordGoalInstances(dayRecordId: number): Promise<boolean> {
        await getDb()
            .delete(dayRecordGoalInstances)
            .where(eq(dayRecordGoalInstances.day_record_id, dayRecordId));

        return true;
    }

    async deleteDayRecordGoalInstancesByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(dayRecordGoalInstances)
            .where(
                inArray(
                    dayRecordGoalInstances.day_record_id,
                    getDb()
                        .select({ id: dayRecords.id })
                        .from(dayRecords)
                        .where(eq(dayRecords.user_id, userId)),
                ),
            );

        return true;
    }

    async deleteDayRecordsByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(dayRecords)
            .where(eq(dayRecords.user_id, userId));

        return true;
    }

    async deleteDayRecordsBetween(userId: number, fromDate: string, toDate: string): Promise<void> {
        // One statement, so a day is never left cached without its goal
        // instances. The foreign key is checked at the end of the statement,
        // by which point both deletes have run.
        await getDb().execute(sql`
            WITH gone AS (
                DELETE FROM ${dayRecords}
                WHERE ${dayRecords.user_id} = ${userId}
                  AND ${dayRecords.date} >= ${fromDate}
                  AND ${dayRecords.date} <= ${toDate}
                RETURNING ${dayRecords.id}
            )
            DELETE FROM ${dayRecordGoalInstances}
            WHERE ${dayRecordGoalInstances.day_record_id} IN (SELECT id FROM gone)
        `);
    }
}
