import { DateTime } from "luxon";
import type { IDayRecordService } from "./interfaces/IDayRecordService";
import type { IPercentageService, CalculatedDayPercentage } from "./interfaces/IPercentageService";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { dayRecordType } from "~~/shared/types/dayRecord.interface";
import getMultiTimezoneDayTimeStamps from "../../getMultiTimezoneDayTimeStamps";

interface DayRecordServiceDependencies {
  percentageService: IPercentageService;
  timezoneService: ITimezoneService;
  settingsRepository: ISettingsRepository;
  dayRecordRepository: IDayRecordRepository;
}

type CalculatedDayRecord = CalculatedDayPercentage;

export class DayRecordService implements IDayRecordService {

    private percentageService: IPercentageService;
    private timezoneService: ITimezoneService;
    private settingsRepository: ISettingsRepository;
    private dayRecordRepository: IDayRecordRepository;

    constructor({ percentageService, timezoneService, settingsRepository, dayRecordRepository }: DayRecordServiceDependencies) {
        this.percentageService = percentageService;
        this.timezoneService = timezoneService;
        this.settingsRepository = settingsRepository;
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

        // A goal is "added/updated" on this day if its active period began within the day.
        const dayStart = date.startOf("day").toSeconds();
        const dayEnd = date.endOf("day").toSeconds();

        return {
            totalPercentage: Number(dayRecord.cached_percentage),
            goalStatuses: goalStatuses.map((status) => ({
                goalId: status.goal_id,
                name: status.name,
                code: status.code,
                color: status.color,
                weight: status.weight,
                min: status.min,
                max: status.max,
                duration: status.duration,
                overrideId: status.override_id,
                overrideReason: status.override_reason,
                goalAddedUpdated:
                    status.period_start != null && status.period_start >= dayStart && status.period_start <= dayEnd,
            })),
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

        const markIncompleteAsFail =
            date.setZone(timezones.EndTimeZoneName).endOf("day") > DateTime.now().setZone(timezones.EndTimeZoneName).startOf("day");

        return await this.percentageService.calculateDayPercentageFromRange(userId, date, dayStart, dayEnd, markIncompleteAsFail);
    }
}
