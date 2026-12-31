import { eq, and, gte, inArray } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { timeGoalOverrides, timeGoals } from "~~/shared/db/schema";
import type { IGoalOverrideRepository } from "./interfaces/IGoalOverrideRepository";
import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";

export class GoalOverrideRepository implements IGoalOverrideRepository {

    async createOverride(override: Omit<GoalOverride, "id">): Promise<number> {
        const inserted = await getDb()
            .insert(timeGoalOverrides)
            .values(override)
            .returning({ id: timeGoalOverrides.id });

        return inserted[0]!.id;
    }

    async getOverrideById(overrideId: number): Promise<GoalOverride | null> {
        const overrides = await getDb()
            .select()
            .from(timeGoalOverrides)
            .where(eq(timeGoalOverrides.id, overrideId));

        return overrides.length > 0 ? overrides[0]! : null;
    }

    async getOverridesByGoalIdsAndDate(goalIds: number[], date: string): Promise<GoalOverride[]> {
        if (goalIds.length === 0) return [];

        return await getDb()
            .select()
            .from(timeGoalOverrides)
            .where(
                and(
                    inArray(timeGoalOverrides.time_goal_id, goalIds),
                    eq(timeGoalOverrides.date, date),
                ),
            );
    }

    async getOverridesByGoalIdsAndDates(goalIds: number[], dates: string[]): Promise<GoalOverride[]> {
        if (goalIds.length === 0 || dates.length === 0) return [];

        return await getDb()
            .select()
            .from(timeGoalOverrides)
            .where(
                and(
                    inArray(timeGoalOverrides.time_goal_id, goalIds),
                    inArray(timeGoalOverrides.date, dates),
                ),
            );
    }

    async updateOverride(overrideId: number, override: Omit<GoalOverride, "id">): Promise<boolean> {
        await getDb()
            .update(timeGoalOverrides)
            .set(override)
            .where(eq(timeGoalOverrides.id, overrideId));

        return true;
    }

    async moveOverridesFromDate(fromGoalId: number, toGoalId: number, fromDate: string): Promise<number> {
        const moved = await getDb()
            .update(timeGoalOverrides)
            .set({ time_goal_id: toGoalId })
            .where(
                and(
                    eq(timeGoalOverrides.time_goal_id, fromGoalId),
                    gte(timeGoalOverrides.date, fromDate),
                ),
            )
            .returning({ id: timeGoalOverrides.id });

        return moved.length;
    }

    async deleteOverride(overrideId: number): Promise<boolean> {
        await getDb()
            .delete(timeGoalOverrides)
            .where(eq(timeGoalOverrides.id, overrideId));

        return true;
    }

    async deleteOverridesByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(timeGoalOverrides)
            .where(
                inArray(
                    timeGoalOverrides.time_goal_id,
                    getDb()
                        .select({ id: timeGoals.id })
                        .from(timeGoals)
                        .where(eq(timeGoals.user_id, userId)),
                ),
            );

        return true;
    }
}
