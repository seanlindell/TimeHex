import type { GoalPeriod } from "./GoalPeriod";

/** A goal period with its version's code: what a goal's chain of versions is rebuilt from (`goalVersionAt`). */
export type GoalVersionPeriod = Pick<GoalPeriod, "time_goal_id" | "start_time" | "end_time"> & { code: string };
