import type { DayCacheService } from "./DayCacheService";
import { DateTime } from "luxon";
import type { Goal } from "~~/shared/types/service/Goal";
import type { Goal as RepositoryGoal } from "~~/shared/types/repository/Goal";
import type { GoalRange } from "~~/shared/types/service/GoalRange";
import type { EditGoalView } from "~~/shared/types/view/EditGoalView";
import type { GoalProgressView } from "~~/shared/types/view/GoalProgressView";
import type { fullTimeGoalType } from "~~/shared/types/fullTimeGoal.interface";
import type { IGoalService, GoalInput } from "./interfaces/IGoalService";
import type { WriteResult } from "./interfaces/WriteResult";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import {
    validateCatalogIdentity,
    validateGoalBuckets,
    validateGoalFavorite,
    validateGoalRanges,
    validateGoalWeight,
} from "~~/shared/utils/catalogValidation";
import type { CatalogIdentity, GoalRangeInput } from "~~/shared/utils/catalogValidation";
import formatDuration from "../../formatDuration";
import resolveGoalRange from "../resolveGoalRange";
import { entryFillTypeOf, ownedEntries, ownedRunningFlow, type CountedEntry } from "./entryOwnership";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

/** A goal write after validation: normalized, typed, and safe to store. */
type ValidatedGoalInput = CatalogIdentity & {
  weight: number;
  favorite: boolean;
  buckets: number[];
  goalRanges: GoalRangeInput[];
};

interface GoalServiceDependencies {
  dayCacheService: DayCacheService;
  goalRepository: IGoalRepository;
  goalOverrideRepository: IGoalOverrideRepository;
  bucketRepository: IBucketRepository;
  entryRepository: IEntryRepository;
  flowRepository: IFlowRepository;
  settingsRepository: ISettingsRepository;
  timezoneService: ITimezoneService;
  transactionManager: ITransactionManager;
}

// Names the bucket, since a goal can have several selected.
function bucketArchivedError(name: string): string {
    return `The bucket "${name}" was deleted, perhaps on another device. Restore it before adding it to a goal.`;
}

export class GoalService implements IGoalService {

    private goalRepository: IGoalRepository;
    private goalOverrideRepository: IGoalOverrideRepository;
    private bucketRepository: IBucketRepository;
    private entryRepository: IEntryRepository;
    private flowRepository: IFlowRepository;
    private settingsRepository: ISettingsRepository;
    private timezoneService: ITimezoneService;
    private transactionManager: ITransactionManager;

    private dayCacheService: DayCacheService;

    constructor({ dayCacheService, goalRepository, goalOverrideRepository, bucketRepository, entryRepository, flowRepository, settingsRepository, timezoneService, transactionManager }: GoalServiceDependencies) {
        this.dayCacheService = dayCacheService;
        this.goalRepository = goalRepository;
        this.goalOverrideRepository = goalOverrideRepository;
        this.bucketRepository = bucketRepository;
        this.entryRepository = entryRepository;
        this.flowRepository = flowRepository;
        this.settingsRepository = settingsRepository;
        this.timezoneService = timezoneService;
        this.transactionManager = transactionManager;
    }

    /**
     * Why these buckets can't be linked to a goal, or null when they can.
     *
     * Every one has to belong to the user, and an archived one is refused
     * unless the goal being edited (`storedGoalId`) already links to it: the
     * goal would count time in a bucket nobody can see, but a goal whose
     * bucket was archived later still has to be editable.
     *
     * Archiving a bucket takes the account's cache lock, which every goal
     * write already holds here, so no bucket can be archived between this
     * read and the write that follows it.
     */
    private async bucketLinkError(userId: number, bucketIds: number[], storedGoalId: number | null): Promise<string | null> {
        if (bucketIds.length === 0) return null;

        const uniqueBucketIds = [...new Set(bucketIds)];
        const databaseBuckets = await this.bucketRepository.getBucketsByIds(uniqueBucketIds, userId);
        if (databaseBuckets.length !== uniqueBucketIds.length) return "One or more of the selected buckets don't exist.";

        let archived = databaseBuckets.filter((bucket) => bucket.deleted);
        if (archived.length > 0 && storedGoalId != null) {
            const rows = await this.goalRepository.getGoalWithBucketsById(storedGoalId, userId);
            const linked = new Set(rows.map((row) => row.bucket?.id));
            archived = archived.filter((bucket) => !linked.has(bucket.id));
        }

        return archived.length === 0 ? null : bucketArchivedError(archived[0]!.name);
    }

    /**
     * Everything a goal write needs, checked and normalized, or the message
     * explaining why it can't be written.
     *
     * Create and edit both go through here, so the two endpoints cannot drift
     * apart. `stored` is the goal being edited, which lets a legacy code or
     * color come back unchanged (see `validateCatalogIdentity`), and a bucket
     * archived since it was linked stay linked (see `bucketLinkError`).
     *
     * The weight and the ranges get no such exemption, deliberately. A name or
     * a color is cosmetic, and refusing one only blocks an unrelated edit — but
     * a weight of zero makes the day's percentage `0 / 0`, and an inverted
     * range is a goal that cannot be met, so carrying either forward would
     * write broken data into a *new* row (an edit versions the goal rather than
     * updating it). The rejection names the field, the form shows it, and the
     * next edit fixes it; `pnpm db:audit` lists the rows waiting for one.
     */
    private async validateInput(
        userId: number,
        input: GoalInput,
        stored: (CatalogIdentity & { id: number }) | null = null,
    ): Promise<{ input: ValidatedGoalInput; error: null } | { input: null; error: string }> {
        const identity = validateCatalogIdentity({ name: input.name, code: input.code, color: input.color }, stored);
        if (identity.identity == null) return { input: null, error: identity.error };

        const weight = validateGoalWeight(input.weight);
        if (weight.weight == null) return { input: null, error: weight.error };

        const favorite = validateGoalFavorite(input.favorite);
        if (favorite.favorite == null) return { input: null, error: favorite.error };

        const buckets = validateGoalBuckets(input.buckets);
        if (buckets.buckets == null) return { input: null, error: buckets.error };

        const goalRanges = validateGoalRanges(input.goalRanges);
        if (goalRanges.ranges == null) return { input: null, error: goalRanges.error };

        const linkError = await this.bucketLinkError(userId, buckets.buckets, stored?.id ?? null);
        if (linkError != null) return { input: null, error: linkError };

        return {
            input: {
                ...identity.identity,
                weight: weight.weight,
                favorite: favorite.favorite,
                buckets: buckets.buckets,
                goalRanges: goalRanges.ranges,
            },
            error: null,
        };
    }

    async getActiveGoalsWithRelations(userId: number, timestamp?: number): Promise<fullTimeGoalType[]> {
        const goalIds = timestamp == null
            ? await this.goalRepository.getActiveGoalIds(userId)
            : await this.goalRepository.getActiveGoalIdsAt(userId, timestamp);

        return await this.goalRepository.getGoalsWithRelationsByIds(goalIds);
    }

    async getGoalsWithRelationsActiveBetween(userId: number, startTime: number, endTime: number): Promise<fullTimeGoalType[]> {
        const goalIds = await this.goalRepository.getGoalIdsActiveBetween(userId, startTime, endTime);
        if (goalIds.length === 0) return [];
        return await this.goalRepository.getGoalsWithRelationsByIds(goalIds);
    }

    async getProgress(userId: number): Promise<GoalProgressView[]> {
        // Resolve the reporting day, duration sources and goal definitions in one snapshot.
        const { dt, dayStart, nextDayStart, userTimeEntries, timeGoalData, overridesByGoalId } =
            await this.transactionManager.runReadOnlySnapshot(async () => {
                const timeline = await this.timezoneService.getTimeline(userId);
                const now = Math.floor(DateTime.now().toSeconds());
                const todayIso = timeline.dateAt(now);
                const dt = DateTime.fromISO(todayIso, { zone: "utc" });
                const { dayStart, nextDayStart } = timeline.bounds(todayIso);
                const today = { start: dayStart, end: nextDayStart };
                const fillType = entryFillTypeOf(await this.settingsRepository.getSettingsByUserId(userId));

                const userTimeEntries: CountedEntry[] = ownedEntries(
                    await this.entryRepository.getEntriesWithBucketOverlappingRange(userId, dayStart, nextDayStart),
                    today,
                    fillType,
                );
                // The running timer counts as the entry it becomes if stopped
                // now, filed the way that entry will be, so stopping it moves no
                // number; the same rule as the day percentage (#290).
                const timeFlow = ownedRunningFlow(
                    await this.flowRepository.getCurrentFlow(userId),
                    today,
                    fillType,
                    now,
                );
                if (timeFlow != null) userTimeEntries.push(timeFlow);

                const timeGoalData = await this.getActiveGoalsWithRelations(userId);
                const overrides = await this.goalOverrideRepository.getOverridesByGoalIdsAndDate(
                    timeGoalData.map((goal) => goal.id),
                    todayIso,
                );
                const overridesByGoalId = new Map(overrides.map((override) => [override.time_goal_id, override]));

                return { dt, dayStart, nextDayStart, userTimeEntries, timeGoalData, overridesByGoalId };
            });

        const dayOfWeek = dt.weekday;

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
                (period) => period.start_time >= dayStart && period.start_time < nextDayStart,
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
        if (parsePositiveInt32(goalId) == null) return null;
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
        if (parsePositiveInt32(goalId) == null) return [];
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

    async createGoal(userId: number, input: GoalInput): Promise<WriteResult> {
        return await this.dayCacheService.mutate(userId, async () => this.createGoalLocked(userId, input));
    }

    private async createGoalLocked(userId: number, input: GoalInput): Promise<WriteResult> {
        const validated = await this.validateInput(userId, input);
        if (validated.input == null) return { success: false, error: validated.error };

        const goal = validated.input;

        await this.transactionManager.run(async () => {
            const goalId = await this.goalRepository.createGoal({
                user_id: userId,
                name: goal.name,
                code: goal.code,
                color: goal.color,
                weight: String(goal.weight),
                favorite: goal.favorite,
            });

            await this.goalRepository.createGoalBuckets(goalId, goal.buckets);

            await this.goalRepository.createGoalRanges(
                goalId,
                goal.goalRanges.map((range) => ({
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

        return { success: true, error: null };
    }

    async updateGoal(userId: number, goalId: number, input: GoalInput): Promise<WriteResult> {
        if (parsePositiveInt32(goalId) == null) return { success: false, error: "Goal not found or not authorized." };
        return await this.dayCacheService.mutate(userId, async () => this.updateGoalLocked(userId, goalId, input));
    }

    private async updateGoalLocked(userId: number, goalId: number, input: GoalInput): Promise<WriteResult> {
        const existingGoal = await this.goalRepository.getGoalByIdUnscoped(goalId);
        if (existingGoal == null || existingGoal.user_id !== userId)
            return { success: false, error: "Goal not found or not authorized." };

        // The goal's own code and color are allowed back unchanged; see
        // BucketService.updateBucket for why old rows keep working.
        const validated = await this.validateInput(userId, input, {
            id: existingGoal.id,
            name: existingGoal.name,
            code: existingGoal.code,
            color: existingGoal.color,
        });
        if (validated.input == null) return { success: false, error: validated.error };

        const goal = validated.input;

        // One instant for both sides of the edit. Reading the clock twice could
        // close the old version at 23:59:59 and open the new one at 00:00:00,
        // leaving neither active at the instant a day is scored (COR-7).
        const cutover = Math.floor(Date.now() / 1000);

        // A day is scored by the version active at its last second, so every
        // day from the cutover's date on now belongs to the new version, and
        // its overrides go with it. Earlier days keep theirs on the old one.
        const timeline = await this.timezoneService.getTimeline(userId);
        const firstNewVersionDate = timeline.dateAt(cutover);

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
            const closedPeriods = await this.goalRepository.endGoalPeriods(existingGoal.id, cutover);
            if (closedPeriods === 0) return false;

            const newGoalId = await this.goalRepository.createGoal({
                user_id: userId,
                name: goal.name,
                code: goal.code,
                color: goal.color,
                weight: String(goal.weight),
                favorite: goal.favorite,
            });

            await this.goalRepository.createGoalBuckets(newGoalId, goal.buckets);

            await this.goalRepository.createGoalRanges(
                newGoalId,
                goal.goalRanges.map((range) => ({
                    minimum: range.Minimum,
                    maximum: range.Maximum,
                    time_type: range.TimeType,
                })),
            );

            await this.goalRepository.createGoalPeriod({
                time_goal_id: newGoalId,
                user_id: userId,
                start_time: cutover,
                end_time: null,
            });

            await this.goalOverrideRepository.moveOverridesFromDate(existingGoal.id, newGoalId, firstNewVersionDate);

            return true;
        });

        if (!versioned)
            return { success: false, error: "This goal was changed somewhere else. Reload and try again." };

        return { success: true, error: null };
    }

    async deleteGoal(goalId: number, userId: number): Promise<WriteResult> {
        if (parsePositiveInt32(goalId) == null) {
            return { success: false, error: "Goal not found or not authorized." };
        }
        return await this.dayCacheService.mutate(userId, async () => this.deleteGoalLocked(goalId, userId));
    }

    private async deleteGoalLocked(goalId: number, userId: number): Promise<WriteResult> {
        const goal = await this.goalRepository.getGoalByIdUnscoped(goalId);
        if (goal == null || goal.user_id !== userId) {
            return { success: false, error: "Goal not found or not authorized." };
        }

        const closed = await this.goalRepository.endGoalPeriods(goalId, Math.floor(Date.now() / 1000));
        if (closed === 0) {
            return { success: false, error: "This goal was changed somewhere else. Reload and try again." };
        }

        return { success: true, error: null };
    }
}
