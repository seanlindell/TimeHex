export type GoalOverride = {
    Id: number;
    TimeGoalId: number;
    Date: string;
    Minimum: number | null;
    Maximum: number | null;
    Reason: string;
};
