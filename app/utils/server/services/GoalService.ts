import { DateTime } from "luxon";
import type { Goal } from "~~/shared/types/service/Goal";
import type { Goal as RepositoryGoal } from "~~/shared/types/repository/Goal";
import type { GoalRange } from "~~/shared/types/service/GoalRange";
import type { EditGoalView } from "~~/shared/types/view/EditGoalView";
import type { GoalProgressView } from "~~/shared/types/view/GoalProgressView";
import type { fullTimeGoalType } from "~~/shared/types/fullTimeGoal.interface";
import type { IGoalService, GoalInput, GoalUpdateResult } from "./interfaces/IGoalService";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { isHexColor } from "~~/shared/utils/color";
import formatDuration from "../../formatDuration";
import resolveGoalRange from "../resolveGoalRange";

interface GoalServiceDependencies {
  goalRepository: IGoalRepository;
  goalOverrideRepository: IGoalOverrideRepository;
  bucketRepository: IBucketRepository;
  entryRepository: IEntryRepository;
  flowRepository: IFlowRepository;
  settingsRepository: ISettingsRepository;
  transactionManager: ITransactionManager;
}

export class GoalService implements IGoalService {

    private goalRepository: IGoalRepository;
    private goalOverrideRepository: IGoalOverrideRepository;
    private bucketRepository: IBucketRepository;
    private entryRepository: IEntryRepository;
    private flowRepository: IFlowRepository;
    private settingsRepository: ISettingsRepository;
    private transactionManager: ITransactionManager;

    constructor({ goalRepository, goalOverrideRepository, bucketRepository, entryRepository, flowRepository, settingsRepository, transactionManager }: GoalServiceDependencies) {
        this.goalRepository = goalRepository;
        this.goalOverrideRepository = goalOverrideRepository;
        this.bucketRepository = bucketRepository;
        this.entryRepository = entryRepository;
        this.flowRepository = flowRepository;
        this.settingsRepository = settingsRepository;
        this.transactionManager = transactionManager;
    }

    /** Returns false when any of the requested bucket ids does not belong to the user. */
    private async ownsAllBuckets(userId: number, bucketIds: number[]): Promise<boolean> {
        if (bucketIds.length === 0) return true;

        const uniqueBucketIds = [...new Set(bucketIds)];
        const databaseBuckets = await this.bucketRepository.getBucketsByIds(uniqueBucketIds, userId);
        return databaseBuckets.length === uniqueBucketIds.length;
    }

    async getActiveGoalsWithRelations(userId: number, timestamp?: number): Promise<fullTimeGoalType[]> {
        const goalIds = timestamp == null
            ? await this.goalRepository.getActiveGoalIds(userId)
            : await this.goalRepository.getActiveGoalIdsAt(userId, timestamp);

        return await this.goalRepository.getGoalsWithRelationsByIds(goalIds);
    }

    async getProgress(userId: number): Promise<GoalProgressView[]> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);

        const dt = DateTime.now().setZone(userTimezone?.timezoneName ?? "America/New_York");
        const dtStart = dt.startOf("day").toSeconds();
        const dtEnd = dt.endOf("day").toSeconds();

        const userTimeEntries = await this.entryRepository.getEntriesAfterEndTime(userId, dtStart);

        const timeFlow = await this.flowRepository.getCurrentFlow(userId);

        if (timeFlow != null) {
            userTimeEntries.push({
                id: 0,
                start_time: timeFlow.start_time,
                end_time: DateTime.now().toSeconds(),
                time_bucket_id: timeFlow.time_bucket_id,
                description: timeFlow.description,
                user_id: userId,
            });
        }

        const dayOfWeek = dt.weekday;

        const timeGoalData = await this.getActiveGoalsWithRelations(userId);
        const overrides = await this.goalOverrideRepository.getOverridesByGoalIdsAndDate(
            timeGoalData.map((goal) => goal.id),
            dt.toISODate() ?? "",
        );
        const overridesByGoalId = new Map(overrides.map((override) => [override.time_goal_id, override]));

        const goalStatuses: GoalProgressView[] = [];

        for (const timeGoal of timeGoalData) {
            let sum = 0;

            for (const timeGoalBuckets of timeGoal.timeGoalBuckets) {
                for (const timeEntry of userTimeEntries) {
                    if (timeEntry.time_bucket_id === timeGoalBuckets.timeBucket.id) {
                        sum += timeEntry.end_time - timeEntry.start_time;
                    }
                }
            }

            const override = overridesByGoalId.get(timeGoal.id);
            const { minimum: timeGoalMinRange, maximum: timeGoalMaxRange } = resolveGoalRange(timeGoal, dayOfWeek, override);

            // A goal is "added/updated" on the day its active period begins: both
            // creating and updating a goal start a fresh period at that moment.
            // Matches the flag `PercentageService` computes for the day reports.
            const goalAddedUpdated = timeGoal.timeGoalPeriods.some(
                (period) => period.start_time >= dtStart && period.start_time <= dtEnd,
            );

            let goalStatus = "incomplete";
            if (
                (timeGoalMaxRange == null || sum <= timeGoalMaxRange) &&
                (timeGoalMinRange == null || sum >= timeGoalMinRange)
            ) {
                goalStatus = "complete";
            } else if (timeGoalMaxRange != null && sum > timeGoalMaxRange) {
                goalStatus = "over";
            }

            goalStatuses.push({
                GoalId: timeGoal.id,
                Name: timeGoal.name,
                Code: timeGoal.code,
                Color: timeGoal.color,
                Min: timeGoalMinRange,
                Max: timeGoalMaxRange,
                Status: goalStatus,
                Duration: sum,
                FormattedDuration: formatDuration(sum),
                OverrideId: override?.id ?? null,
                OverrideReason: override?.reason ?? null,
                GoalAddedUpdated: goalAddedUpdated,
            });
        }

        return goalStatuses;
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
        if (!isHexColor(input.color)) return false;
        if (!(await this.ownsAllBuckets(userId, input.buckets))) return false;

        await this.transactionManager.run(async () => {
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
        });

        return true;
    }

    async updateGoal(userId: number, goalId: number, input: GoalInput): Promise<GoalUpdateResult> {
        const existingGoal = await this.goalRepository.getGoalByIdUnscoped(goalId);
        if (existingGoal == null || existingGoal.user_id !== userId)
            return { success: false, error: "Goal not found or not authorized." };

        // The goal's own color is allowed back unchanged; see
        // BucketService.updateBucket for why old rows keep working.
        if (!isHexColor(input.color) && input.color !== existingGoal.color)
            return { success: false, error: "Color must be a hex value such as #4f46e5." };

        if (!(await this.ownsAllBuckets(userId, input.buckets)))
            return { success: false, error: "Goal not found or not authorized." };

        // Editing versions the goal, and superseded versions stay queryable for
        // historical reports — so a client holding a stale id (a form opened
        // before the goal was edited elsewhere) can still post it. Editing that
        // id would fork the goal into two live versions, both counted by
        // `goal/progress` and the day percentages.
        //
        // Closing the period *is* the check: the update matches only an open
        // period, so a stale id — or the loser of two concurrent edits, which
        // serializes on the same row — closes nothing and writes nothing. A read
        // beforehand could not do this; both racers would pass it.
        const versioned = await this.transactionManager.run(async () => {
            const closedPeriods = await this.goalRepository.endGoalPeriods(existingGoal.id, Math.floor(Date.now() / 1000));
            if (closedPeriods === 0) return false;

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
        });

        if (!versioned)
            return { success: false, error: "This goal was changed somewhere else. Reload and try again." };

        return { success: true, error: null };
    }

    async deleteGoal(goalId: number, userId: number): Promise<boolean> {
        const goal = await this.goalRepository.getGoalByIdUnscoped(goalId);
        if (goal != null && goal.user_id !== userId) return false;

        await this.goalRepository.endGoalPeriods(goalId, Math.floor(Date.now() / 1000));

        return true;
    }
}
