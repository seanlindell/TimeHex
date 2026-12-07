import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { DateTime } from "luxon";
import type { IPercentageService, WatchDayPercentage, CalculatedDayPercentage } from "./interfaces/IPercentageService";
import type { GoalCompletionPointView } from "~~/shared/types/view/GoalCompletionPointView";
import type { IGoalService } from "./interfaces/IGoalService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IEntryRepository, EntryWithBucket } from "../repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import singleDayTimeStamps from "../../singleDayTimeStamps";
import formatDuration from "../../formatDuration";
import resolveGoalRange from "../resolveGoalRange";
import { entryFillTypeOf, ownedEntries } from "./entryOwnership";
import type { Settings } from "~~/shared/types/repository/Settings";

interface PercentageServiceDependencies {
  goalService: IGoalService;
  settingsRepository: ISettingsRepository;
  entryRepository: IEntryRepository;
  flowRepository: IFlowRepository;
  goalOverrideRepository: IGoalOverrideRepository;
  transactionManager: ITransactionManager;
}

export class PercentageService implements IPercentageService {

    private goalService: IGoalService;
    private settingsRepository: ISettingsRepository;
    private entryRepository: IEntryRepository;
    private flowRepository: IFlowRepository;
    private goalOverrideRepository: IGoalOverrideRepository;
    private transactionManager: ITransactionManager;

    constructor({ goalService, settingsRepository, entryRepository, flowRepository, goalOverrideRepository, transactionManager }: PercentageServiceDependencies) {
        this.goalService = goalService;
        this.settingsRepository = settingsRepository;
        this.entryRepository = entryRepository;
        this.flowRepository = flowRepository;
        this.goalOverrideRepository = goalOverrideRepository;
        this.transactionManager = transactionManager;
    }

    /** One-off overrides for the given goals on the given day, keyed by goal id. */
    private async getOverridesByGoalId(goalIds: number[], date: DateTime): Promise<Map<number, GoalOverride>> {
        const overrides = await this.goalOverrideRepository.getOverridesByGoalIdsAndDate(goalIds, date.toISODate() ?? "");
        return new Map(overrides.map((override) => [override.time_goal_id, override]));
    }

    /**
     * The entries a day owns under the account's "Entry Day Ownership"
     * setting, each cut to the day under split_time (`entryOwnership.ts`).
     */
    private async getOwnedEntries(
        userId: number,
        settings: Settings | null,
        dayStart: number,
        nextDayStart: number,
    ): Promise<EntryWithBucket[]> {
        return ownedEntries(
            await this.entryRepository.getEntriesWithBucketOverlappingRange(userId, dayStart, nextDayStart),
            { start: dayStart, end: nextDayStart },
            entryFillTypeOf(settings),
        );
    }

    async calculateDayPercentage(userId: number, date: DateTime): Promise<number> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";

        const { dayStart, nextDayStart } = singleDayTimeStamps(date, finalTimeZone);

        const markIncompleteAsFail =
            DateTime.now().setZone(finalTimeZone).startOf("day").toSeconds() > date.startOf("day").toSeconds();

        const result = await this.calculateDayPercentageFromRange(userId, date, dayStart, nextDayStart, markIncompleteAsFail);
        return result.totalPercentage;
    }

    async calculateDayPercentageFromRange(
        userId: number,
        date: DateTime,
        dayStart: number,
        nextDayStart: number,
        markIncompleteAsFail: boolean,
    ): Promise<CalculatedDayPercentage> {
        const userSettings = await this.settingsRepository.getSettingsByUserId(userId);
        const entries = await this.getOwnedEntries(userId, userSettings, dayStart, nextDayStart);

        const dayOfWeek = date.weekday;

        const timeGoalData = await this.goalService.getActiveGoalsWithRelations(userId, nextDayStart - 1);
        const overridesByGoalId = await this.getOverridesByGoalId(timeGoalData.map((goal) => goal.id), date);

        const goalStatuses: CalculatedDayPercentage["goalStatuses"] = [];

        for (const timeGoal of timeGoalData) {
            let sum = 0;

            for (const timeGoalBuckets of timeGoal.timeGoalBuckets) {
                for (const timeEntry of entries) {
                    if (timeEntry.time_bucket_id === timeGoalBuckets.timeBucket.id) {
                        sum += timeEntry.end_time - timeEntry.start_time;
                    }
                }
            }

            const override = overridesByGoalId.get(timeGoal.id);
            const { minimum: timeGoalMinRange, maximum: timeGoalMaxRange } = resolveGoalRange(timeGoal, dayOfWeek, override);

            // A goal is "added/updated" on the day its active period begins: both
            // creating and updating a goal start a fresh period at that moment.
            const goalAddedUpdated = timeGoal.timeGoalPeriods.some(
                (period) => period.start_time >= dayStart && period.start_time < nextDayStart,
            );

            let goalStatus = "incomplete";
            let goalComplete = false;
            if (
                (timeGoalMaxRange == null || sum <= timeGoalMaxRange) &&
                (timeGoalMinRange == null || sum >= timeGoalMinRange)
            ) {
                goalComplete = true;
                goalStatus = "complete";
            } else if (timeGoalMaxRange != null && sum > timeGoalMaxRange) {
                goalStatus = "over";
            }

            if (goalStatus === "incomplete" && markIncompleteAsFail) {
                goalStatus = "fail";
            }

            goalStatuses.push({
                goalId: timeGoal.id,
                name: timeGoal.name,
                code: timeGoal.code,
                color: timeGoal.color,
                weight: finiteWeight(timeGoal.weight),
                min: timeGoalMinRange,
                max: timeGoalMaxRange,
                status: goalStatus,
                complete: goalComplete,
                duration: sum,
                formattedDuration: formatDuration(sum),
                overrideId: override?.id ?? null,
                overrideReason: override?.reason ?? null,
                goalAddedUpdated,
            });
        }

        const calculationType = userSettings?.goal_percentage_calculation_type;

        if (calculationType === "weight_per_goal" || (calculationType === "weight_per_minute" && !goalStatuses.some(goal => (goal.min ?? 0) * goal.weight > 0))) {
            if (goalStatuses.length === 0) return { totalPercentage: 0, goalStatuses: [] };
            let completedGoals = 0;
            let goalWeightDenominator = 0;
            for (const goal of goalStatuses) {
                goalWeightDenominator += goal.weight;
                if (goal.complete) {
                    completedGoals += goal.weight;
                } else {
                    if (goal.max != null && goal.duration > goal.max && goal.max > 0) {
                        completedGoals -= goal.weight * (goal.duration - goal.max) / goal.max;
                    } else if (goal.min != null && goal.duration < goal.min && goal.min > 0) {
                        completedGoals += goal.weight * goal.duration / goal.min;
                    }
                }
            }
            return { totalPercentage: finitePercentage(completedGoals, goalWeightDenominator), goalStatuses };
        }

        if (calculationType === "weight_per_minute") {
            if (goalStatuses.length === 0) return { totalPercentage: 0, goalStatuses: [] };
            let minimumGoalTime = 0;
            let actualGoalTime = 0;
            for (const goal of goalStatuses) {
                minimumGoalTime += (goal.min ?? 0) * goal.weight;
                if (goal.status === "complete") {
                    actualGoalTime += (goal.min ?? 0) * goal.weight;
                }
                else if (goal.status === "over") {
                    actualGoalTime -= (goal.duration - (goal.max ?? 0)) * goal.weight;
                }
                else {
                    actualGoalTime += goal.duration * goal.weight;
                }
            }
            return { totalPercentage: finitePercentage(actualGoalTime, minimumGoalTime), goalStatuses };
        }

        return { totalPercentage: 0, goalStatuses: [] };
    }

    async getTodayPercentage(userId: number): Promise<number> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const dt = DateTime.now().setZone(userTimezone?.timezoneName ?? "America/New_York");

        return await this.calculateDayPercentage(userId, dt);
    }

    async getTodayGoalStatuses(userId: number): Promise<dataGoalStatusType[]> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";
        const date = DateTime.now().setZone(finalTimeZone);

        const { dayStart, nextDayStart } = singleDayTimeStamps(date, finalTimeZone);

        // The day is still in progress, so incomplete goals stay incomplete (not failed).
        const { goalStatuses } = await this.calculateDayPercentageFromRange(userId, date, dayStart, nextDayStart, false);

        return goalStatuses.map((goal) => ({
            goalId: goal.goalId,
            name: goal.name,
            code: goal.code,
            color: goal.color,
            min: goal.min,
            max: goal.max,
            status: goal.status,
            complete: goal.complete,
            duration: goal.duration,
            formattedDuration: goal.formattedDuration,
            overrideId: goal.overrideId,
            overrideReason: goal.overrideReason,
            goalAddedUpdated: goal.goalAddedUpdated,
        }));
    }

    async getTodayGoalCompletionSeries(userId: number): Promise<GoalCompletionPointView[]> {
        const { finalTimeZone, date, dayStart, nextDayStart, entries, timeGoalData, userSettings, currentFlow, overridesByGoalId } =
            await this.transactionManager.runReadOnlySnapshot(async () => {
                const userTimezone = await this.settingsRepository.getUserTimezone(userId);
                const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";
                const date = DateTime.now().setZone(finalTimeZone);
                const { dayStart, nextDayStart } = singleDayTimeStamps(date, finalTimeZone);
                const userSettings = await this.settingsRepository.getSettingsByUserId(userId);
                const entries = await this.getOwnedEntries(userId, userSettings, dayStart, nextDayStart);
                const timeGoalData = await this.goalService.getActiveGoalsWithRelations(userId, nextDayStart - 1);
                const currentFlow = await this.flowRepository.getCurrentFlow(userId);
                const overridesByGoalId = await this.getOverridesByGoalId(timeGoalData.map((goal) => goal.id), date);

                return { finalTimeZone, date, dayStart, nextDayStart, entries, timeGoalData, userSettings, currentFlow, overridesByGoalId };
            });

        // Sample once per minute from the start of the day up to "now". Because the
        // per-minute spacing is uniform, the chart's index-based x-axis reads as a
        // proportional time-of-day axis, and a one-minute drop renders as the sharp
        // "spike down" we want when a capped goal goes overtime.
        const SAMPLE_SECONDS = 60;
        const nowSec = Math.floor(date.toSeconds());
        const endSec = Math.min(nowSec, nextDayStart);

        const calculationType = userSettings?.goal_percentage_calculation_type ?? null;

        // Count the currently running flow as a still-growing entry that ends "now",
        // so the line keeps climbing through the active session (matching the Goal
        // Progress widget, which also folds the live flow into today's totals).
        const sourceEntries: { time_bucket_id: number | null; start_time: number; end_time: number }[] = [...entries];
        if (currentFlow != null) {
            sourceEntries.push({
                time_bucket_id: currentFlow.time_bucket_id,
                start_time: currentFlow.start_time,
                end_time: nowSec,
            });
        }

        const dayOfWeek = date.weekday;

        // Resolve each goal once: today's min/max range (or its one-off override),
        // its weight, and the entries whose bucket feeds it. The accumulated
        // duration of those entries is the only thing that changes over the day,
        // so everything else is fixed.
        const goals: GoalSample[] = timeGoalData.map((timeGoal) => {
            const bucketIds = new Set(timeGoal.timeGoalBuckets.map((b) => b.timeBucket.id));

            const { minimum: min, maximum: max } = resolveGoalRange(timeGoal, dayOfWeek, overridesByGoalId.get(timeGoal.id));

            const contributingEntries = sourceEntries
                .filter((entry) => entry.time_bucket_id != null && bucketIds.has(entry.time_bucket_id))
                .map((entry) => ({ start: entry.start_time, end: entry.end_time }));

            return { min, max, weight: finiteWeight(timeGoal.weight), contributingEntries };
        });

        const points: GoalCompletionPointView[] = [];
        for (let t = dayStart; t < endSec; t += SAMPLE_SECONDS) {
            points.push(this.completionPoint(goals, t, finalTimeZone, calculationType));
        }
        // Always finish exactly at "now" so the line reaches the current moment even
        // when it doesn't fall on a minute boundary.
        points.push(this.completionPoint(goals, endSec, finalTimeZone, calculationType));

        return points;
    }

    private completionPoint(
        goals: GoalSample[],
        t: number,
        timezone: string,
        calculationType: string | null,
    ): GoalCompletionPointView {
        return {
            Time: DateTime.fromSeconds(t, { zone: timezone }).toFormat("HH:mm"),
            Completion: completionAt(goals, t, calculationType),
        };
    }

    async getRecentDayPercentages(userId: number): Promise<WatchDayPercentage[]> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const today = DateTime.now().setZone(userTimezone?.timezoneName ?? "America/New_York");

        const last7Days = [];
        for (let i = 6; i >= 0; i--) {
            last7Days.push(today.minus({ days: i }));
        }

        const dayPercentages: WatchDayPercentage[] = [];
        for (const day of last7Days) {
            dayPercentages.push({
                date: day.toFormat("MM/dd"),
                day: day.toFormat("ccc"),
                percentage: (await this.calculateDayPercentage(userId, day)).toFixed(0) + "%",
            });
        }

        return dayPercentages;
    }
}

/** A goal reduced to what the completion-over-time series needs. */
type GoalSample = {
    min: number | null;
    max: number | null;
    weight: number;
    /** Entries (start/end in epoch seconds) whose bucket contributes to this goal. */
    contributingEntries: { start: number; end: number }[];
};

/**
 * Total time (seconds) a goal's entries have contributed by time `t`. Each entry
 * ramps linearly from its start to its end, so a still-running portion counts the
 * time elapsed so far rather than jumping by its full duration at the end.
 */
function durationAt(entries: { start: number; end: number }[], t: number): number {
    let total = 0;
    for (const entry of entries) {
        const elapsed = Math.min(t, entry.end) - entry.start;
        if (elapsed > 0) total += Math.min(elapsed, entry.end - entry.start);
    }
    return total;
}

/** Whether a goal's accumulated duration sits within its [min, max] range. */
function isComplete(duration: number, min: number | null, max: number | null): boolean {
    return (max == null || duration <= max) && (min == null || duration >= min);
}

/**
 * Overall goal-completion percentage for the given accumulated durations, using
 * the same per-goal contribution rules as `calculateDayPercentageFromRange`. The
 * weight denominators are constant over the day, so this is what makes the line
 * piecewise-linear (and discontinuous at a max crossing) between samples.
 */
function completionAt(goals: GoalSample[], t: number, calculationType: string | null): number {
    if (goals.length === 0) return 0;

    if (calculationType === "weight_per_goal" || (calculationType === "weight_per_minute" && !goals.some(goal => (goal.min ?? 0) * goal.weight > 0))) {
        let denominator = 0;
        let numerator = 0;
        for (const goal of goals) {
            denominator += goal.weight;
            const duration = durationAt(goal.contributingEntries, t);
            if (isComplete(duration, goal.min, goal.max)) {
                numerator += goal.weight;
            } else if (goal.max != null && duration > goal.max && goal.max > 0) {
                numerator -= (goal.weight * (duration - goal.max)) / goal.max;
            } else if (goal.min != null && duration < goal.min && goal.min > 0) {
                numerator += (goal.weight * duration) / goal.min;
            }
        }
        return denominator > 0 ? round(finitePercentage(numerator, denominator)) : 0;
    }

    if (calculationType === "weight_per_minute") {
        let denominator = 0;
        let numerator = 0;
        for (const goal of goals) {
            denominator += (goal.min ?? 0) * goal.weight;
            const duration = durationAt(goal.contributingEntries, t);
            if (isComplete(duration, goal.min, goal.max)) {
                numerator += (goal.min ?? 0) * goal.weight;
            } else if (goal.max != null && duration > goal.max) {
                numerator -= (duration - goal.max) * goal.weight;
            } else {
                numerator += duration * goal.weight;
            }
        }
        return denominator > 0 ? round(finitePercentage(numerator, denominator)) : 0;
    }

    return 0;
}

function round(value: number): number {
    return Math.round(value * 100) / 100;
}

/** A zero minimum budget uses per-goal scoring; malformed legacy weights cannot leak NaN. */
function finitePercentage(numerator: number, denominator: number): number {
    if (!(denominator > 0) || !Number.isFinite(numerator) || !Number.isFinite(denominator)) return 0;
    const result = numerator / denominator * 100;
    return Number.isFinite(result) ? result : 0;
}

function finiteWeight(value: string | number): number {
    const weight = Number(value);
    return Number.isFinite(weight) && weight > 0 ? weight : 0;
}
