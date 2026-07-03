export type GoalOverride = {
    id: number;
    time_goal_id: number;
    date: string;
    minimum: number | null;
    maximum: number | null;
    reason: string;
};
