import { scheduler } from "node:timers/promises";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { DateTime } from "luxon";
import type { IPercentageService, WatchDayPercentage, CalculatedDayPercentage } from "./interfaces/IPercentageService";
import type { GoalCompletionPointView } from "~~/shared/types/view/GoalCompletionPointView";
import type { IGoalService } from "./interfaces/IGoalService";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import formatDuration from "../../formatDuration";
import resolveGoalRange from "../resolveGoalRange";
import { entryFillTypeOf, ownedEntries, ownedRunningFlow, type CountedEntry } from "./entryOwnership";
import type { Settings } from "~~/shared/types/repository/Settings";
import { dayPercentageParts, finitePercentage, finiteWeight, goalDayStatus, isPercentageCalculationType, sumGoalDuration } from "../dayPercentageMath";

interface PercentageServiceDependencies {
  goalService: IGoalService;
  settingsRepository: ISettingsRepository;
  entryRepository: IEntryRepository;
  flowRepository: IFlowRepository;
  goalOverrideRepository: IGoalOverrideRepository;
  timezoneService: ITimezoneService;
  transactionManager: ITransactionManager;
}

export class PercentageService implements IPercentageService {

    private goalService: IGoalService;
    private settingsRepository: ISettingsRepository;
    private entryRepository: IEntryRepository;
    private flowRepository: IFlowRepository;
    private goalOverrideRepository: IGoalOverrideRepository;
    private timezoneService: ITimezoneService;
    private transactionManager: ITransactionManager;

    constructor({ goalService, settingsRepository, entryRepository, flowRepository, goalOverrideRepository, timezoneService, transactionManager }: PercentageServiceDependencies) {
        this.goalService = goalService;
        this.settingsRepository = settingsRepository;
        this.entryRepository = entryRepository;
        this.flowRepository = flowRepository;
        this.goalOverrideRepository = goalOverrideRepository;
        this.timezoneService = timezoneService;
        this.transactionManager = transactionManager;
    }

    /** One-off overrides for the given goals on the given day, keyed by goal id. */
    private async getOverridesByGoalId(goalIds: number[], date: DateTime): Promise<Map<number, GoalOverride>> {
        const overrides = await this.goalOverrideRepository.getOverridesByGoalIdsAndDate(goalIds, date.toISODate() ?? "");
        return new Map(overrides.map((override) => [override.time_goal_id, override]));
    }

    /**
     * What a day counts under the account's "Entry Day Ownership" setting
     * (`entryOwnership.ts`): the stored entries it owns, each cut to the day
     * under split_time, and, while the day is still open, the part of the
     * running timer it would own once the timer is stopped. Run it inside a
     * snapshot, so a timer stopped between the two reads is counted once.
     */
    private async getCountedEntries(
        userId: number,
        settings: Settings | null,
        dayStart: number,
        nextDayStart: number,
        now: number,
    ): Promise<CountedEntry[]> {
        const range = { start: dayStart, end: nextDayStart };
        const fillType = entryFillTypeOf(settings);
        const entries: CountedEntry[] = ownedEntries(
            await this.entryRepository.getEntriesWithBucketOverlappingRange(userId, dayStart, nextDayStart),
            range,
            fillType,
        );
        // A closed day never counts the timer, so skip the read for the
        // calendar's past days.
        if (dayStart <= now && now < nextDayStart) {
            const flow = ownedRunningFlow(await this.flowRepository.getCurrentFlow(userId), range, fillType, now);
            if (flow != null) entries.push(flow);
        }
        return entries;
    }

    async calculateDayPercentage(userId: number, date: DateTime): Promise<number> {
        const isoDate = date.toISODate();
        if (isoDate == null) return 0;

        return await this.transactionManager.runReadOnlySnapshot(async () => {
            const timeline = await this.timezoneService.getTimeline(userId);
            const { dayStart, nextDayStart } = timeline.bounds(isoDate);
            const now = Math.floor(DateTime.now().toSeconds());
            const result = await this.calculateDayPercentageFromRange(
                userId,
                DateTime.fromISO(isoDate, { zone: "utc" }),
                dayStart,
                nextDayStart,
                now >= nextDayStart,
            );
            return result.totalPercentage;
        });
    }

    async calculateDayPercentageFromRange(
        userId: number,
        date: DateTime,
        dayStart: number,
        nextDayStart: number,
        markIncompleteAsFail: boolean,
    ): Promise<CalculatedDayPercentage> {
        // A skipped date has equal boundaries and holds no entries or goals.
        if (!(dayStart < nextDayStart)) {
            return { totalPercentage: 0, goalStatuses: [] };
        }
        // One snapshot for the setting, the entries, the running timer and
        // the goals: a timer stopped between the entry read and the timer read
        // would otherwise drop out of the day, or count twice. It joins the
        // transaction a caller already holds (the day composite, the day-record
        // cache's lock).
        const { userSettings, entries, timeGoalData, overridesByGoalId } = await this.transactionManager.runReadOnlySnapshot(async () => {
            const userSettings = await this.settingsRepository.getSettingsByUserId(userId);
            const now = Math.floor(DateTime.now().toSeconds());
            const entries = await this.getCountedEntries(userId, userSettings, dayStart, nextDayStart, now);
            const timeGoalData = await this.goalService.getActiveGoalsWithRelations(userId, nextDayStart - 1);
            const overridesByGoalId = await this.getOverridesByGoalId(timeGoalData.map((goal) => goal.id), date);
            return { userSettings, entries, timeGoalData, overridesByGoalId };
        });

        const dayOfWeek = date.weekday;

        const goalStatuses: CalculatedDayPercentage["goalStatuses"] = [];

        for (const timeGoal of timeGoalData) {
            const sum = sumGoalDuration(timeGoal.timeGoalBuckets.map((goalBucket) => goalBucket.timeBucket.id), entries);

            const override = overridesByGoalId.get(timeGoal.id);
            const { minimum: timeGoalMinRange, maximum: timeGoalMaxRange } = resolveGoalRange(timeGoal, dayOfWeek, override);

            // A goal is "added/updated" on the day its active period begins: both
            // creating and updating a goal start a fresh period at that moment.
            const goalAddedUpdated = timeGoal.timeGoalPeriods.some(
                (period) => period.start_time >= dayStart && period.start_time < nextDayStart,
            );

            const dayStatus = goalDayStatus(sum, timeGoalMinRange, timeGoalMaxRange);
            const goalComplete = dayStatus === "complete";
            const goalStatus: string = dayStatus === "incomplete" && markIncompleteAsFail ? "fail" : dayStatus;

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

        if (isPercentageCalculationType(calculationType)) {
            if (goalStatuses.length === 0) return { totalPercentage: 0, goalStatuses: [] };
            const { numerator, denominator } = dayPercentageParts(goalStatuses, calculationType);
            return { totalPercentage: finitePercentage(numerator, denominator), goalStatuses };
        }

        return { totalPercentage: 0, goalStatuses: [] };
    }

    async getTodayPercentage(userId: number): Promise<number> {
        return await this.transactionManager.runReadOnlySnapshot(async () => {
            const timeline = await this.timezoneService.getTimeline(userId);
            const now = Math.floor(DateTime.now().toSeconds());
            const todayIso = timeline.dateAt(now);
            const { dayStart, nextDayStart } = timeline.bounds(todayIso);
            const result = await this.calculateDayPercentageFromRange(
                userId,
                DateTime.fromISO(todayIso, { zone: "utc" }),
                dayStart,
                nextDayStart,
                false,
            );
            return result.totalPercentage;
        });
    }

    async getTodayGoalStatuses(userId: number): Promise<dataGoalStatusType[]> {
        const { goalStatuses } = await this.transactionManager.runReadOnlySnapshot(async () => {
            const timeline = await this.timezoneService.getTimeline(userId);
            const now = Math.floor(DateTime.now().toSeconds());
            const todayIso = timeline.dateAt(now);
            const { dayStart, nextDayStart } = timeline.bounds(todayIso);
            // The day is still in progress, so incomplete goals stay incomplete (not failed).
            return await this.calculateDayPercentageFromRange(
                userId,
                DateTime.fromISO(todayIso, { zone: "utc" }),
                dayStart,
                nextDayStart,
                false,
            );
        });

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
        const { timeline, date, nowSec, dayStart, nextDayStart, entries, timeGoalData, userSettings, overridesByGoalId } =
            await this.transactionManager.runReadOnlySnapshot(async () => {
                const timeline = await this.timezoneService.getTimeline(userId);
                const nowSec = Math.floor(DateTime.now().toSeconds());
                const todayIso = timeline.dateAt(nowSec);
                const date = DateTime.fromISO(todayIso, { zone: "utc" });
                const { dayStart, nextDayStart } = timeline.bounds(todayIso);
                const userSettings = await this.settingsRepository.getSettingsByUserId(userId);
                // The running timer is among the entries, as the entry it
                // becomes if stopped now, and only the part today will own. It
                // ramps up to "now" like any entry, so the line climbs through
                // the session and ends where the Goal Progress ring stands.
                const entries = await this.getCountedEntries(userId, userSettings, dayStart, nextDayStart, nowSec);
                const timeGoalData = await this.goalService.getActiveGoalsWithRelations(userId, nextDayStart - 1);
                const overridesByGoalId = await this.getOverridesByGoalId(timeGoalData.map((goal) => goal.id), date);

                return { timeline, date, nowSec, dayStart, nextDayStart, entries, timeGoalData, userSettings, overridesByGoalId };
            });

        // Sample once per minute from the start of the day up to "now". Because the
        // per-minute spacing is uniform, the chart's index-based x-axis reads as a
        // proportional time-of-day axis, and a one-minute drop renders as the sharp
        // "spike down" we want when a capped goal goes overtime.
        const SAMPLE_SECONDS = 60;
        const endSec = Math.min(nowSec, nextDayStart);

        const calculationType = userSettings?.goal_percentage_calculation_type ?? null;

        const dayOfWeek = date.weekday;

        // Resolve each goal once: today's min/max range (or its one-off override),
        // its weight, and the entries whose bucket feeds it. The accumulated
        // duration of those entries is the only thing that changes over the day,
        // so everything else is fixed.
        const goals: GoalSample[] = timeGoalData.map((timeGoal) => {
            const bucketIds = new Set(timeGoal.timeGoalBuckets.map((b) => b.timeBucket.id));

            const { minimum: min, maximum: max } = resolveGoalRange(timeGoal, dayOfWeek, overridesByGoalId.get(timeGoal.id));

            const contributingEntries = entries
                .filter((entry) => entry.time_bucket_id != null && bucketIds.has(entry.time_bucket_id))
                .map((entry) => ({ start: entry.start_time, end: entry.end_time }));

            return { min, max, weight: finiteWeight(timeGoal.weight), contributingEntries };
        });

        const points: GoalCompletionPointView[] = [];
        for (let t = dayStart; t < endSec; t += SAMPLE_SECONDS) {
            points.push(this.completionPoint(goals, t, timeline.zoneAt(t), calculationType));
            // The snapshot is closed. Yield between batches of samples so
            // other requests can run without changing the captured "now".
            if (points.length % 30 === 0) await scheduler.yield();
        }
        // Always finish exactly at "now" so the line reaches the current moment even
        // when it doesn't fall on a minute boundary.
        points.push(this.completionPoint(goals, endSec, timeline.zoneAt(endSec), calculationType));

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
        return await this.transactionManager.runReadOnlySnapshot(async () => {
            const timeline = await this.timezoneService.getTimeline(userId);
            const now = Math.floor(DateTime.now().toSeconds());
            const today = DateTime.fromISO(timeline.dateAt(now), { zone: "utc" });

            const dayPercentages: WatchDayPercentage[] = [];
            for (let i = 6; i >= 0; i--) {
                const day = today.minus({ days: i });
                const { dayStart, nextDayStart } = timeline.bounds(day.toISODate()!);
                const { totalPercentage } = await this.calculateDayPercentageFromRange(
                    userId,
                    day,
                    dayStart,
                    nextDayStart,
                    now >= nextDayStart,
                );
                dayPercentages.push({
                    date: day.toFormat("MM/dd"),
                    day: day.toFormat("ccc"),
                    percentage: totalPercentage.toFixed(0) + "%",
                });
            }

            return dayPercentages;
        });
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

/**
 * Overall goal-completion percentage at time `t`, through the same formula as
 * `calculateDayPercentageFromRange` (`dayPercentageMath`). The weight
 * denominators are constant over the day, so this is what makes the line
 * piecewise-linear (and discontinuous at a max crossing) between samples.
 */
function completionAt(goals: GoalSample[], t: number, calculationType: string | null): number {
    if (goals.length === 0 || !isPercentageCalculationType(calculationType)) return 0;

    const { numerator, denominator } = dayPercentageParts(
        goals.map((goal) => ({ duration: durationAt(goal.contributingEntries, t), min: goal.min, max: goal.max, weight: goal.weight })),
        calculationType,
    );
    return round(finitePercentage(numerator, denominator));
}

function round(value: number): number {
    return Math.round(value * 100) / 100;
}
