import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { DateTime } from "luxon";
import type { ISuggestionService } from "./interfaces/ISuggestionService";
import type { IGoalService } from "./interfaces/IGoalService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IGoalOverrideRepository } from "../repositories/interfaces/IGoalOverrideRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type {
    WhatNextGoalEffectView,
    WhatNextGoalView,
    WhatNextSuggestionView,
    WhatNextView,
} from "~~/shared/types/view/WhatNextView";
import {
    dayPercentageParts,
    effectiveCalculationType,
    finiteDayPercentage,
    finiteWeight,
    goalDayStatus,
    goalPercentageShare,
    isPercentageCalculationType,
    sumGoalDuration,
    type GoalProgress,
    type PercentageCalculationType,
} from "../dayPercentageMath";
import resolveGoalRange from "../resolveGoalRange";
import { entryFillTypeOf, ownedEntries } from "./entryOwnership";
import singleDayTimeStamps from "../../singleDayTimeStamps";
import { DEFAULT_TIMEZONE_NAME } from "./TimezoneService";
import { WHAT_NEXT_DEFAULT_MINUTES } from "~~/shared/utils/whatNextMinutes";

interface SuggestionServiceDependencies {
  transactionManager: ITransactionManager;
  goalService: IGoalService;
  settingsRepository: ISettingsRepository;
  entryRepository: IEntryRepository;
  flowRepository: IFlowRepository;
  goalOverrideRepository: IGoalOverrideRepository;
  bucketRepository: IBucketRepository;
}

/** An entry as the day calculation sums it. */
type CountedEntry = { time_bucket_id: number | null; start_time: number; end_time: number };

/** A goal counted today, resolved once: who it is, which buckets feed it, and its range. */
type TodayGoal = {
    id: number;
    name: string;
    code: string;
    color: string;
    weight: number;
    bucketIds: number[];
    min: number | null;
    max: number | null;
};

/** A bucket's simulated outcome, before rounding, kept for the ranking. */
type RankedSuggestion = {
    view: WhatNextSuggestionView;
    /** Repository order (by code), the final tie-break. */
    order: number;
    /** Goals the window leaves past their maximum. */
    goalsOverAfter: number;
};

export class SuggestionService implements ISuggestionService {

    private transactionManager: ITransactionManager;
    private goalService: IGoalService;
    private settingsRepository: ISettingsRepository;
    private entryRepository: IEntryRepository;
    private flowRepository: IFlowRepository;
    private goalOverrideRepository: IGoalOverrideRepository;
    private bucketRepository: IBucketRepository;

    constructor({ transactionManager, goalService, settingsRepository, entryRepository, flowRepository, goalOverrideRepository, bucketRepository }: SuggestionServiceDependencies) {
        this.transactionManager = transactionManager;
        this.goalService = goalService;
        this.settingsRepository = settingsRepository;
        this.entryRepository = entryRepository;
        this.flowRepository = flowRepository;
        this.goalOverrideRepository = goalOverrideRepository;
        this.bucketRepository = bucketRepository;
    }

    async getWhatNext(userId: number, minutes: number): Promise<WhatNextView> {
        // Banking/switching on another device must not leave elapsed time
        // between the entry read and the flow read.
        return this.transactionManager.runReadOnlySnapshot(() => this.getWhatNextSnapshot(userId, minutes));
    }

    private async getWhatNextSnapshot(userId: number, minutes: number): Promise<WhatNextView> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const zone = userTimezone?.timezoneName ?? DEFAULT_TIMEZONE_NAME;
        const now = DateTime.now().setZone(zone);
        const nowSeconds = Math.floor(now.toSeconds());
        const { dayStart, nextDayStart } = singleDayTimeStamps(now, zone);

        const requestedSeconds = (Number.isSafeInteger(minutes) && minutes > 0 ? minutes : WHAT_NEXT_DEFAULT_MINUTES) * 60;
        const secondsLeftToday = Math.max(0, nextDayStart - nowSeconds);
        // What is ranked is today's number, so the window stops at midnight.
        // Past it, an entry would count towards tomorrow under the default
        // day ownership (the day an entry ends in), and only its part before
        // midnight under split_time.
        const windowSeconds = Math.min(requestedSeconds, secondsLeftToday);

        // The same reads, with the same bounds and day ownership, as
        // `calculateDayPercentageFromRange`.
        const settings = await this.settingsRepository.getSettingsByUserId(userId);
        const today = { start: dayStart, end: nextDayStart };
        const fillType = entryFillTypeOf(settings);
        const owned = (source: readonly CountedEntry[]): CountedEntry[] => ownedEntries(source, today, fillType);
        const entries = owned(await this.entryRepository.getEntriesWithBucketOverlappingRange(userId, dayStart, nextDayStart));
        const activeGoals = await this.goalService.getActiveGoalsWithRelations(userId, nextDayStart - 1);
        const overrides = await this.goalOverrideRepository.getOverridesByGoalIdsAndDate(
            activeGoals.map((goal) => goal.id),
            now.toISODate() ?? "",
        );
        const overridesByGoalId = new Map(overrides.map((override) => [override.time_goal_id, override]));
        const storedCalculationType = settings?.goal_percentage_calculation_type;
        const calculationType = isPercentageCalculationType(storedCalculationType) ? storedCalculationType : null;

        const flow = await this.flowRepository.getCurrentFlow(userId);
        const buckets = await this.bucketRepository.getActiveBuckets(userId);

        // The running timer counts as the entry it would be if stopped now,
        // and today owns what the account's day ownership gives it: all of
        // it under end_time, none of it under start_time when it started
        // yesterday, today's part under split_time.
        const runningFlow: CountedEntry | null = flow != null && nowSeconds > flow.start_time
            ? { time_bucket_id: flow.time_bucket_id, start_time: flow.start_time, end_time: nowSeconds }
            : null;
        const countedEntries: CountedEntry[] = [...entries, ...owned(runningFlow == null ? [] : [runningFlow])];

        const goals: TodayGoal[] = activeGoals.map((goal) => {
            const { minimum, maximum } = resolveGoalRange(goal, now.weekday, overridesByGoalId.get(goal.id));
            return {
                id: goal.id,
                name: goal.name,
                code: goal.code,
                color: goal.color,
                weight: finiteWeight(goal.weight),
                bucketIds: goal.timeGoalBuckets.map((goalBucket) => goalBucket.timeBucket.id),
                min: minimum,
                max: maximum,
            };
        });

        const progressFor = (source: readonly CountedEntry[]): GoalProgress[] =>
            goals.map((goal) => ({ duration: sumGoalDuration(goal.bucketIds, source), min: goal.min, max: goal.max, weight: goal.weight }));

        const before = progressFor(countedEntries);
        const currentPercentage = finiteDayPercentage(before, calculationType);
        // The type the formula scores with depends on ranges and weights only,
        // so it is the same before and after.
        const scoringType = calculationType != null ? effectiveCalculationType(before, calculationType) : null;
        const denominator = scoringType != null ? dayPercentageParts(before, scoringType).denominator : 0;

        const ranked: RankedSuggestion[] = buckets.map((bucket, order) => {
            const windowEnd = nowSeconds + windowSeconds;
            const after = progressFor(runningFlow != null && runningFlow.time_bucket_id === bucket.id
                // Keeping the timer going makes it one longer entry, which
                // belongs where that entry would (under start_time, to the day
                // it started).
                ? [...entries, ...owned([{ ...runningFlow, end_time: windowEnd }])]
                // Switching stops it now and starts a new entry, today's.
                : [...countedEntries, ...owned([{ time_bucket_id: bucket.id, start_time: nowSeconds, end_time: windowEnd }])]);
            const percentage = finiteDayPercentage(after, calculationType);

            const effects: WhatNextGoalEffectView[] = [];
            goals.forEach((goal, index) => {
                if (!goal.bucketIds.includes(bucket.id)) return;
                effects.push(this.toGoalEffect(goal, before[index]!, after[index]!, scoringType, denominator));
            });

            return {
                order,
                goalsOverAfter: effects.filter((effect) => effect.OverMaximumAfter).length,
                view: {
                    BucketId: bucket.id,
                    Name: bucket.name,
                    Code: bucket.code,
                    Color: bucket.color,
                    IsRunning: flow != null && flow.time_bucket_id === bucket.id,
                    Percentage: round(percentage),
                    Gain: round(percentage - currentPercentage),
                    Goals: effects,
                },
            };
        });

        ranked.sort((a, b) =>
            // Rounded gains, so float noise cannot reorder two equal buckets.
            b.view.Gain - a.view.Gain
            // Among equals, the one that pushes fewer goals over their maximum
            // (it matters where the percentage cannot show it, e.g. per-minute
            // weighting with no minimums at all).
            || a.goalsOverAfter - b.goalsOverAfter
            // Then the running bucket: keeping going needs no switch.
            || Number(b.view.IsRunning) - Number(a.view.IsRunning)
            || a.order - b.order,
        );

        return {
            RequestedSeconds: requestedSeconds,
            WindowSeconds: windowSeconds,
            EndsAtMidnight: windowSeconds < requestedSeconds,
            SecondsLeftToday: secondsLeftToday,
            CalculationType: calculationType,
            CurrentPercentage: round(currentPercentage),
            RunningBucketId: flow?.time_bucket_id ?? null,
            Goals: goals.map((goal, index) => this.toGoalView(goal, before[index]!.duration, secondsLeftToday)),
            Suggestions: ranked.map((suggestion) => suggestion.view),
        };
    }

    private toGoalView(goal: TodayGoal, duration: number, secondsLeftToday: number): WhatNextGoalView {
        const remainingToMinimum = remainingToMinimumOf(goal.min, duration);

        return {
            GoalId: goal.id,
            Name: goal.name,
            Code: goal.code,
            Color: goal.color,
            Weight: goal.weight,
            Minimum: goal.min,
            Maximum: goal.max,
            Duration: duration,
            Status: goalDayStatus(duration, goal.min, goal.max),
            RemainingToMinimum: remainingToMinimum,
            RoomBeforeMaximum: goal.max == null ? null : Math.max(0, Math.min(goal.max - duration, secondsLeftToday)),
            MinimumReachableToday: (remainingToMinimum ?? 0) <= secondsLeftToday,
        };
    }

    private toGoalEffect(
        goal: TodayGoal,
        before: GoalProgress,
        after: GoalProgress,
        scoringType: PercentageCalculationType | null,
        denominator: number,
    ): WhatNextGoalEffectView {
        // The denominator is the same before and after (it depends on ranges
        // and weights, never on time), so each goal's change in numerator over
        // it is that goal's part of the day's change. The unrounded parts add up;
        // independently rounding each part can leave a small difference from the total.
        const gain = scoringType != null && denominator > 0
            ? ((goalPercentageShare(after, scoringType).numerator - goalPercentageShare(before, scoringType).numerator) / denominator) * 100
            : 0;

        return {
            GoalId: goal.id,
            Name: goal.name,
            Code: goal.code,
            Color: goal.color,
            Gain: round(gain),
            DurationAfter: after.duration,
            StatusAfter: goalDayStatus(after.duration, goal.min, goal.max),
            RemainingToMinimumAfter: remainingToMinimumOf(goal.min, after.duration),
            OverMaximumAfter: goal.max != null && after.duration > goal.max,
        };
    }
}

function remainingToMinimumOf(min: number | null, duration: number): number | null {
    return min == null ? null : Math.max(0, min - duration);
}

/** Two decimals, as the completion series rounds; `+ 0` turns -0 into 0. */
function round(value: number): number {
    return Math.round(value * 100) / 100 + 0;
}
