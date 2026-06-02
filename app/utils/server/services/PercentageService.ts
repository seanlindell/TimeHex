import { DateTime } from "luxon";
import type { IPercentageService, WatchDayPercentage } from "./interfaces/IPercentageService";
import type { IGoalService } from "./interfaces/IGoalService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import singleDayTimeStamps from "../../singleDayTimeStamps";

interface PercentageServiceDependencies {
  goalService: IGoalService;
  settingsRepository: ISettingsRepository;
  entryRepository: IEntryRepository;
}

export class PercentageService implements IPercentageService {

    private goalService: IGoalService;
    private settingsRepository: ISettingsRepository;
    private entryRepository: IEntryRepository;

    constructor({ goalService, settingsRepository, entryRepository }: PercentageServiceDependencies) {
        this.goalService = goalService;
        this.settingsRepository = settingsRepository;
        this.entryRepository = entryRepository;
    }

    async calculateDayPercentage(userId: number, date: DateTime): Promise<number> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";

        let { dayStart, dayEnd } = singleDayTimeStamps(date, finalTimeZone);
        dayStart = Math.floor(dayStart);
        dayEnd = Math.floor(dayEnd);

        const entries = await this.entryRepository.getEntriesWithBucketByEndTimeRange(userId, dayStart, dayEnd, 0);

        const dayOfWeek = date.weekday;
        const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;

        const timeGoalData = await this.goalService.getActiveGoalsWithRelations(userId, Math.floor(date.endOf("day").toSeconds()));

        const goalStatuses: {
            weight: number;
            min: number | null;
            max: number | null;
            status: string;
            complete: boolean;
            duration: number;
        }[] = [];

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
            if (
                goalStatus === "incomplete" &&
                DateTime.now().setZone(finalTimeZone).startOf("day").toSeconds() >
                    date.startOf("day").toSeconds()
            ) {
                goalStatus = "fail";
            }

            goalStatuses.push({
                weight: Number(timeGoal.weight),
                min: timeGoalMinRange,
                max: timeGoalMaxRange,
                status: goalStatus,
                complete: goalComplete,
                duration: sum,
            });
        }

        const userSettings = await this.settingsRepository.getSettingsByUserId(userId);
        const calculationType = userSettings?.goal_percentage_calculation_type;

        if (calculationType === "weight_per_goal") {
            if (goalStatuses.length === 0) return 0;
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
            return (completedGoals / goalWeightDenominator) * 100;
        }

        if (calculationType === "weight_per_minute") {
            if (goalStatuses.length === 0) return 0;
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
            return (actualGoalTime / minimumGoalTime) * 100;
        }

        return 0;
    }

    async getTodayPercentage(userId: number): Promise<number> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const dt = DateTime.now().setZone(userTimezone?.timezoneName ?? "America/New_York");

        return await this.calculateDayPercentage(userId, dt);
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
