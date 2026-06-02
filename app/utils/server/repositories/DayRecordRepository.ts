import { eq, and } from "drizzle-orm";
import { db } from "~~/shared/db";
import { dayRecords, dayRecordGoalInstances, timeGoals } from "~~/shared/db/schema";
import type { IDayRecordRepository, DayRecordGoalInstanceWithGoal } from "./interfaces/IDayRecordRepository";
import type { DayRecord } from "~~/shared/types/repository/DayRecord";
import type { DayRecordGoalInstance } from "~~/shared/types/repository/DayRecordGoalInstance";

export class DayRecordRepository implements IDayRecordRepository {

    async getDayRecordByDate(userId: number, date: string): Promise<DayRecord | null> {
        const result = await db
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
        const inserted = await db
            .insert(dayRecords)
            .values(record)
            .returning({ id: dayRecords.id });

        return inserted[0]!.id;
    }

    async deleteDayRecord(dayRecordId: number, userId: number): Promise<boolean> {
        await db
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
        return await db
            .select({
                name: timeGoals.name,
                code: timeGoals.code,
                color: timeGoals.color,
                weight: timeGoals.weight,
                min: dayRecordGoalInstances.cached_time_minimum,
                max: dayRecordGoalInstances.cached_time_maximum,
                duration: dayRecordGoalInstances.duration,
            })
            .from(dayRecordGoalInstances)
            .leftJoin(timeGoals, eq(dayRecordGoalInstances.time_goal_id, timeGoals.id))
            .where(eq(dayRecordGoalInstances.day_record_id, dayRecordId));
    }

    async createDayRecordGoalInstances(instances: Omit<DayRecordGoalInstance, "id">[]): Promise<boolean> {
        if (instances.length === 0) return true;

        await db
            .insert(dayRecordGoalInstances)
            .values(instances);

        return true;
    }

    async deleteDayRecordGoalInstances(dayRecordId: number): Promise<boolean> {
        await db
            .delete(dayRecordGoalInstances)
            .where(eq(dayRecordGoalInstances.day_record_id, dayRecordId));

        return true;
    }
}
