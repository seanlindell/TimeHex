import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";

export interface IGoalOverrideRepository {

    createOverride(override: Omit<GoalOverride, "id">): Promise<number>;

    getOverrideById(overrideId: number): Promise<GoalOverride | null>;

    /** Overrides that apply to any of the given goals on the given ISO date. */
    getOverridesByGoalIdsAndDate(goalIds: number[], date: string): Promise<GoalOverride[]>;

    updateOverride(overrideId: number, override: Omit<GoalOverride, "id">): Promise<boolean>;

    deleteOverride(overrideId: number): Promise<boolean>;

    deleteOverridesByUserId(userId: number): Promise<boolean>;
}
