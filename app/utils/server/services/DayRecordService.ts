import { DateTime } from "luxon";
import type { IDayRecordService } from "./interfaces/IDayRecordService";
import type { IGoalService } from "./interfaces/IGoalService";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { dayRecordType } from "~~/shared/types/dayRecord.interface";
import getMultiTimezoneDayTimeStamps from "../../getMultiTimezoneDayTimeStamps";
import formatDuration from "../../formatDuration";

interface DayRecordServiceDependencies {
  goalService: IGoalService;
  timezoneService: ITimezoneService;
  settingsRepository: ISettingsRepository;
  entryRepository: IEntryRepository;
  dayRecordRepository: IDayRecordRepository;
}

type CalculatedDayRecord = {
  totalPercentage: number;
  goalStatuses: {
    goalId: number;
    name: string;
    code: string;
    color: string;
    min: number | null;
    max: number | null;
    duration: number;
    weight: number;
    status: string;
    complete: boolean;
    formattedDuration: string;
  }[];
};

export class DayRecordService implements IDayRecordService {

    private goalService: IGoalService;
    private timezoneService: ITimezoneService;
    private settingsRepository: ISettingsRepository;
    private entryRepository: IEntryRepository;
    private dayRecordRepository: IDayRecordRepository;

    constructor({ goalService, timezoneService, settingsRepository, entryRepository, dayRecordRepository }: DayRecordServiceDependencies) {
        this.goalService = goalService;
        this.timezoneService = timezoneService;
        this.settingsRepository = settingsRepository;
        this.entryRepository = entryRepository;
        this.dayRecordRepository = dayRecordRepository;
    }

    async getDayRecord(userId: number, date: DateTime, forceUpdate: boolean = false): Promise<dayRecordType> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const now = DateTime.now().setZone(userTimezone?.timezoneName ?? "America/New_York");

        if (date.startOf("day") > now) {
            await this.clearDayRecord(userId, date);
            return {
                totalPercentage: null,
                goalStatuses: [],
            };
        }

        if (date.hasSame(now, "day")) {
            await this.clearDayRecord(userId, date);
            return await this.calculateDayRecord(userId, date);
        }
        else {
            const cachedDayStats = await this.getCachedDayRecord(userId, date);
            if (forceUpdate || cachedDayStats.totalPercentage == null) {
                return await this.createOrUpdateDayRecord(userId, date);
            }
            return cachedDayStats;
        }
    }

    private async getCachedDayRecord(userId: number, date: DateTime): Promise<dayRecordType> {
        const dayRecord = await this.dayRecordRepository.getDayRecordByDate(userId, date.toISODate() ?? "");

        if (dayRecord == null) {
            return {
                totalPercentage: null,
                goalStatuses: [],
            };
        }

        const goalStatuses = await this.dayRecordRepository.getDayRecordGoalInstancesWithGoal(dayRecord.id);

        return {
            totalPercentage: Number(dayRecord.cached_percentage),
            goalStatuses: goalStatuses,
        };
    }

    private async createOrUpdateDayRecord(userId: number, date: DateTime): Promise<CalculatedDayRecord> {
        const validIsoDate = date.toISODate();

        if (validIsoDate == null)
            throw new Error("Invalid date");

        const existingRecord = await this.dayRecordRepository.getDayRecordByDate(userId, validIsoDate);

        if (existingRecord != null) {
            await this.dayRecordRepository.deleteDayRecordGoalInstances(existingRecord.id);
            await this.dayRecordRepository.deleteDayRecord(existingRecord.id, userId);
        }

        const newRecord = await this.calculateDayRecord(userId, date);

        const newDayRecordId = await this.dayRecordRepository.createDayRecord({
            user_id: userId,
            date: validIsoDate,
            cached_percentage: newRecord.totalPercentage.toFixed(2),
            last_updated: DateTime.now().toISO({ includeOffset: false }) ?? "",
        });

        await this.dayRecordRepository.createDayRecordGoalInstances(
            newRecord.goalStatuses.map((goalStatus) => ({
                day_record_id: newDayRecordId,
                time_goal_id: goalStatus.goalId,
                time_goal_exception: false,
                last_updated: DateTime.now().toISO({ includeOffset: false }) ?? "",
                duration: goalStatus.duration,
                cached_time_minimum: goalStatus.min,
                cached_time_maximum: goalStatus.max,
            })),
        );

        return newRecord;
    }

    private async clearDayRecord(userId: number, date: DateTime): Promise<void> {
        const validIsoDate = date.toISODate();
        if (validIsoDate == null)
            throw new Error("Invalid date");

        const existingRecord = await this.dayRecordRepository.getDayRecordByDate(userId, validIsoDate);

        if (existingRecord != null) {
            await this.dayRecordRepository.deleteDayRecordGoalInstances(existingRecord.id);
            await this.dayRecordRepository.deleteDayRecord(existingRecord.id, userId);
        }
    }

    private async calculateDayRecord(userId: number, date: DateTime): Promise<CalculatedDayRecord> {
        const isoDate = date.toISODate();
        if (isoDate == null)
            throw new Error("Invalid date");

        const timezones = await this.timezoneService.getTimezonesForDay(userId, isoDate);

        let { dayStart, dayEnd } = getMultiTimezoneDayTimeStamps(date, timezones.StartTimeZoneName, timezones.EndTimeZoneName);
        dayStart = Math.floor(dayStart);
        dayEnd = Math.floor(dayEnd);

        const entries = await this.entryRepository.getEntriesWithBucketByEndTimeRange(userId, dayStart, dayEnd, 0);

        const dayOfWeek = date.weekday;
        const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;

        const timeGoalData = await this.goalService.getActiveGoalsWithRelations(userId, Math.floor(date.endOf("day").toSeconds()));

        const goalStatuses: CalculatedDayRecord["goalStatuses"] = [];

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
                date.setZone(timezones.EndTimeZoneName).endOf("day") > DateTime.now().setZone(timezones.EndTimeZoneName).startOf("day")
            ) {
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
            if (goalStatuses.length === 0)
                return { totalPercentage: 0, goalStatuses: [] };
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
            return { totalPercentage: (completedGoals / goalWeightDenominator) * 100, goalStatuses: goalStatuses };
        }

        if (calculationType === "weight_per_minute") {
            if (goalStatuses.length === 0)
                return { totalPercentage: 0, goalStatuses: [] };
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
            return { totalPercentage: (actualGoalTime / minimumGoalTime) * 100, goalStatuses: goalStatuses };
        }

        return { totalPercentage: 0, goalStatuses: [] };
    }
}
