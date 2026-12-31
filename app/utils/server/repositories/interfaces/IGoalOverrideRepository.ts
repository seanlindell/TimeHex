import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";

export interface IGoalOverrideRepository {

    createOverride(override: Omit<GoalOverride, "id">): Promise<number>;

    getOverrideById(overrideId: number): Promise<GoalOverride | null>;

    /** Overrides that apply to any of the given goals on the given ISO date. */
    getOverridesByGoalIdsAndDate(goalIds: number[], date: string): Promise<GoalOverride[]>;

    /** Overrides that apply to any of the given goals on any of the given ISO dates. */
    getOverridesByGoalIdsAndDates(goalIds: number[], dates: string[]): Promise<GoalOverride[]>;

    updateOverride(overrideId: number, override: Omit<GoalOverride, "id">): Promise<boolean>;

    /**
     * Moves the overrides of one goal version dated `fromDate` or later onto
     * another, returning how many moved. Used when an edit supersedes a version.
     */
    moveOverridesFromDate(fromGoalId: number, toGoalId: number, fromDate: string): Promise<number>;

    deleteOverride(overrideId: number): Promise<boolean>;

    deleteOverridesByUserId(userId: number): Promise<boolean>;
}
