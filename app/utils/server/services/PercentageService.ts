import { DateTime } from "luxon";
import type { IPercentageService, WatchDayPercentage, CalculatedDayPercentage } from "./interfaces/IPercentageService";
import type { GoalCompletionPointView } from "~~/shared/types/view/GoalCompletionPointView";
import type { IGoalService } from "./interfaces/IGoalService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import singleDayTimeStamps from "../../singleDayTimeStamps";
import formatDuration from "../../formatDuration";

interface PercentageServiceDependencies {
  goalService: IGoalService;
  settingsRepository: ISettingsRepository;
  entryRepository: IEntryRepository;
  flowRepository: IFlowRepository;
}

export class PercentageService implements IPercentageService {

    private goalService: IGoalService;
    private settingsRepository: ISettingsRepository;
    private entryRepository: IEntryRepository;
    private flowRepository: IFlowRepository;

    constructor({ goalService, settingsRepository, entryRepository, flowRepository }: PercentageServiceDependencies) {
        this.goalService = goalService;
        this.settingsRepository = settingsRepository;
        this.entryRepository = entryRepository;
        this.flowRepository = flowRepository;
    }

    async calculateDayPercentage(userId: number, date: DateTime): Promise<number> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";

        let { dayStart, dayEnd } = singleDayTimeStamps(date, finalTimeZone);
        dayStart = Math.floor(dayStart);
        dayEnd = Math.floor(dayEnd);

        const markIncompleteAsFail =
            DateTime.now().setZone(finalTimeZone).startOf("day").toSeconds() > date.startOf("day").toSeconds();

        const result = await this.calculateDayPercentageFromRange(userId, date, dayStart, dayEnd, markIncompleteAsFail);
        return result.totalPercentage;
    }

    async calculateDayPercentageFromRange(
        userId: number,
        date: DateTime,
        dayStart: number,
        dayEnd: number,
        markIncompleteAsFail: boolean,
    ): Promise<CalculatedDayPercentage> {
        const entries = await this.entryRepository.getEntriesWithBucketByEndTimeRange(userId, dayStart, dayEnd, 0);

        const dayOfWeek = date.weekday;
        const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;

        const timeGoalData = await this.goalService.getActiveGoalsWithRelations(userId, Math.floor(date.endOf("day").toSeconds()));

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

            let timeGoalMinRange: number | null = null;
            let timeGoalMaxRange: number | null = null;

            switch (timeGoal.timeGoalRanges[0]?.time_type) {
                case "all_days":
                    timeGoalMinRange = timeGoal.timeGoalRanges[0]!.minimum;
                    timeGoalMaxRange = timeGoal.timeGoalRanges[0]!.maximum;
                    break;
                case "weekdays":
                case "weekends":
                    timeGoalMinRange = timeGoal.timeGoalRanges[isWeekend ? 1 : 0]!.minimum;
                    timeGoalMaxRange = timeGoal.timeGoalRanges[isWeekend ? 1 : 0]!.maximum;
                    break;
                case "monday":
                case "tuesday":
                case "wednesday":
                case "thursday":
                case "friday":
                case "saturday":
                case "sunday":
                    timeGoalMinRange = timeGoal.timeGoalRanges[dayOfWeek - 1]!.minimum;
                    timeGoalMaxRange = timeGoal.timeGoalRanges[dayOfWeek - 1]!.maximum;
                    break;
            }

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
                weight: Number(timeGoal.weight),
                min: timeGoalMinRange,
                max: timeGoalMaxRange,
                status: goalStatus,
                complete: goalComplete,
                duration: sum,
                formattedDuration: formatDuration(sum),
            });
        }

        const userSettings = await this.settingsRepository.getSettingsByUserId(userId);
        const calculationType = userSettings?.goal_percentage_calculation_type;

        if (calculationType === "weight_per_goal") {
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
            return { totalPercentage: (completedGoals / goalWeightDenominator) * 100, goalStatuses };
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
            return { totalPercentage: (actualGoalTime / minimumGoalTime) * 100, goalStatuses };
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

        let { dayStart, dayEnd } = singleDayTimeStamps(date, finalTimeZone);
        dayStart = Math.floor(dayStart);
        dayEnd = Math.floor(dayEnd);

        // The day is still in progress, so incomplete goals stay incomplete (not failed).
        const { goalStatuses } = await this.calculateDayPercentageFromRange(userId, date, dayStart, dayEnd, false);

        return goalStatuses.map((goal) => ({
            name: goal.name,
            code: goal.code,
            color: goal.color,
            min: goal.min,
            max: goal.max,
            status: goal.status,
            complete: goal.complete,
            duration: goal.duration,
            formattedDuration: goal.formattedDuration,
        }));
    }

    async getTodayGoalCompletionSeries(userId: number): Promise<GoalCompletionPointView[]> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";
        const date = DateTime.now().setZone(finalTimeZone);

        let { dayStart, dayEnd } = singleDayTimeStamps(date, finalTimeZone);
        dayStart = Math.floor(dayStart);
        dayEnd = Math.floor(dayEnd);

        // Sample once per minute from the start of the day up to "now". Because the
        // per-minute spacing is uniform, the chart's index-based x-axis reads as a
        // proportional time-of-day axis, and a one-minute drop renders as the sharp
        // "spike down" we want when a capped goal goes overtime.
        const SAMPLE_SECONDS = 60;
        const nowSec = Math.floor(date.toSeconds());
        const endSec = Math.min(nowSec, dayEnd);

        const entries = await this.entryRepository.getEntriesWithBucketByEndTimeRange(userId, dayStart, dayEnd, 0);
        const timeGoalData = await this.goalService.getActiveGoalsWithRelations(
            userId,
            Math.floor(date.endOf("day").toSeconds()),
        );
        const userSettings = await this.settingsRepository.getSettingsByUserId(userId);
        const calculationType = userSettings?.goal_percentage_calculation_type ?? null;

        // Count the currently running flow as a still-growing entry that ends "now",
        // so the line keeps climbing through the active session (matching the Goal
        // Progress widget, which also folds the live flow into today's totals).
        const sourceEntries: { time_bucket_id: number | null; start_time: number; end_time: number }[] = [...entries];
        const currentFlow = await this.flowRepository.getCurrentFlow(userId);
        if (currentFlow != null) {
            sourceEntries.push({
                time_bucket_id: currentFlow.time_bucket_id,
                start_time: currentFlow.start_time,
                end_time: nowSec,
            });
        }

        const dayOfWeek = date.weekday;
        const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;

        // Resolve each goal once: today's min/max range, its weight, and the
        // entries whose bucket feeds it. The accumulated duration of those entries
        // is the only thing that changes over the day, so everything else is fixed.
        const goals: GoalSample[] = timeGoalData.map((timeGoal) => {
            const bucketIds = new Set(timeGoal.timeGoalBuckets.map((b) => b.timeBucket.id));

            let min: number | null = null;
            let max: number | null = null;
            switch (timeGoal.timeGoalRanges[0]?.time_type) {
                case "all_days":
                    min = timeGoal.timeGoalRanges[0]?.minimum ?? null;
                    max = timeGoal.timeGoalRanges[0]?.maximum ?? null;
                    break;
                case "weekdays":
                case "weekends":
                    min = timeGoal.timeGoalRanges[isWeekend ? 1 : 0]?.minimum ?? null;
                    max = timeGoal.timeGoalRanges[isWeekend ? 1 : 0]?.maximum ?? null;
                    break;
                case "monday":
                case "tuesday":
                case "wednesday":
                case "thursday":
                case "friday":
                case "saturday":
                case "sunday":
                    min = timeGoal.timeGoalRanges[dayOfWeek - 1]?.minimum ?? null;
                    max = timeGoal.timeGoalRanges[dayOfWeek - 1]?.maximum ?? null;
                    break;
            }

            const contributingEntries = sourceEntries
                .filter((entry) => entry.time_bucket_id != null && bucketIds.has(entry.time_bucket_id))
                .map((entry) => ({ start: entry.start_time, end: entry.end_time }));

            return { min, max, weight: Number(timeGoal.weight), contributingEntries };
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

    if (calculationType === "weight_per_goal") {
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
        return denominator > 0 ? round((numerator / denominator) * 100) : 0;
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
        return denominator > 0 ? round((numerator / denominator) * 100) : 0;
    }

    return 0;
}

function round(value: number): number {
    return Math.round(value * 100) / 100;
}
