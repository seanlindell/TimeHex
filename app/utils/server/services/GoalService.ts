import type { Goal } from "~~/shared/types/service/Goal";
import type { Goal as RepositoryGoal } from "~~/shared/types/repository/Goal";
import type { GoalRange } from "~~/shared/types/service/GoalRange";
import type { EditGoalView } from "~~/shared/types/view/EditGoalView";
import type { IGoalService, GoalInput } from "./interfaces/IGoalService";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";

interface GoalServiceDependencies {
  goalRepository: IGoalRepository;
}

export class GoalService implements IGoalService {

    private goalRepository: IGoalRepository;

    constructor({ goalRepository }: GoalServiceDependencies) {
        this.goalRepository = goalRepository;
    }

    private toServiceModel(goal: RepositoryGoal): Goal {
        return {
            Id: goal.id,
            Name: goal.name,
            Code: goal.code,
            Color: goal.color,
            UserId: goal.user_id,
            Favorite: goal.favorite,
            Weight: goal.weight,
            Hash: goal.hash,
        };
    }

    async getActiveGoals(userId: number): Promise<Goal[]> {
        const goals = await this.goalRepository.getGoalsWithActivePeriod(userId);
        return goals.map((goal) => this.toServiceModel(goal));
    }

    async getGoalById(goalId: number, userId: number): Promise<EditGoalView | null> {
        const rows = await this.goalRepository.getGoalWithBucketsById(goalId, userId);
        if (rows.length < 1) return null;

        const buckets: number[] = [];
        for (const row of rows) {
            if (row.bucket?.id != null) {
                buckets.push(row.bucket.id);
            }
        }

        const goal = rows[0]!.goal;

        return {
            Id: goal.id,
            Name: goal.name,
            Code: goal.code,
            Weight: Number(goal.weight),
            Color: goal.color,
            UserId: goal.user_id,
            Favorite: goal.favorite,
            Buckets: buckets,
        };
    }

    async getGoalRanges(goalId: number, userId: number): Promise<GoalRange[]> {
        const goal = await this.goalRepository.getGoalByIdUnscoped(goalId);
        if (goal == null || goal.user_id !== userId) return [];

        const ranges = await this.goalRepository.getGoalRangesByGoalId(goalId);

        return ranges.map((range) => ({
            Id: range.id,
            TimeGoalId: range.time_goal_id,
            Minimum: range.minimum,
            Maximum: range.maximum,
            TimeType: range.time_type,
        }));
    }

    async createGoal(userId: number, input: GoalInput): Promise<boolean> {
        const goalId = await this.goalRepository.createGoal({
            user_id: userId,
            name: input.name,
            code: input.code,
            color: input.color,
            weight: String(input.weight),
            favorite: input.favorite,
        });

        await this.goalRepository.createGoalBuckets(goalId, input.buckets);

        await this.goalRepository.createGoalRanges(
            goalId,
            input.goalRanges.map((range) => ({
                minimum: range.Minimum,
                maximum: range.Maximum,
                time_type: range.TimeType,
            })),
        );

        await this.goalRepository.createGoalPeriod({
            time_goal_id: goalId,
            user_id: userId,
            start_time: Math.floor(Date.now() / 1000),
            end_time: null,
        });

        return true;
    }

    async updateGoal(userId: number, goalId: number, input: GoalInput): Promise<boolean> {
        const existingGoal = await this.goalRepository.getGoalByIdUnscoped(goalId);
        if (existingGoal == null || existingGoal.user_id !== userId) return false;

        await this.goalRepository.endGoalPeriods(existingGoal.id, Math.floor(Date.now() / 1000));

        const newGoalId = await this.goalRepository.createGoal({
            user_id: userId,
            name: input.name,
            code: input.code,
            color: input.color,
            weight: String(input.weight),
            favorite: input.favorite,
        });

        await this.goalRepository.createGoalBuckets(newGoalId, input.buckets);

        await this.goalRepository.createGoalRanges(
            newGoalId,
            input.goalRanges.map((range) => ({
                minimum: range.Minimum,
                maximum: range.Maximum,
                time_type: range.TimeType,
            })),
        );

        await this.goalRepository.createGoalPeriod({
            time_goal_id: newGoalId,
            user_id: userId,
            start_time: Math.floor(Date.now() / 1000),
            end_time: null,
        });

        return true;
    }

    async deleteGoal(goalId: number, userId: number): Promise<boolean> {
        const goal = await this.goalRepository.getGoalByIdUnscoped(goalId);
        if (goal != null && goal.user_id !== userId) return false;

        await this.goalRepository.endGoalPeriods(goalId, Math.floor(Date.now() / 1000));

        return true;
    }
}
