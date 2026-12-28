import type { DayCacheService } from "./DayCacheService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import { DateTime } from "luxon";
import type { IDayRecordService } from "./interfaces/IDayRecordService";
import type { IPercentageService, CalculatedDayPercentage } from "./interfaces/IPercentageService";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { DayRecord } from "~~/shared/types/repository/DayRecord";
import type { Settings } from "~~/shared/types/repository/Settings";
import type { IDayRecordRepository, DayRecordGoalInstanceWithGoal } from "../repositories/interfaces/IDayRecordRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { dayRecordType } from "~~/shared/types/dayRecord.interface";
import type { DayBounds, TimezoneTimeline } from "./timezoneTimeline";
import { entryFillTypeOf, firstOwnedDate } from "./entryOwnership";

interface DayRecordServiceDependencies {
  dayCacheService: DayCacheService;
  settingsRepository: ISettingsRepository;
  percentageService: IPercentageService;
  timezoneService: ITimezoneService;
  dayRecordRepository: IDayRecordRepository;
  entryRepository: IEntryRepository;
}

type CalculatedDayRecord = CalculatedDayPercentage;

/**
 * The most days `getDayRecordsForRange` answers for. The month grid asks for
 * 42 (six weeks); 62 leaves room for any two-month view.
 */
export const MAX_RECORD_RANGE_DAYS = 62;

export class DayRecordService implements IDayRecordService {
    private dayCacheService: DayCacheService;

    private settingsRepository: ISettingsRepository;
    private percentageService: IPercentageService;
    private timezoneService: ITimezoneService;
    private dayRecordRepository: IDayRecordRepository;
    private entryRepository: IEntryRepository;

    constructor({ dayCacheService, settingsRepository, percentageService, timezoneService, dayRecordRepository, entryRepository }: DayRecordServiceDependencies) {
        this.dayCacheService = dayCacheService;
        this.settingsRepository = settingsRepository;
        this.percentageService = percentageService;
        this.timezoneService = timezoneService;
        this.dayRecordRepository = dayRecordRepository;
        this.entryRepository = entryRepository;
    }

    async getDayRecord(userId: number, date: DateTime, forceUpdate: boolean = false): Promise<dayRecordType> {
        return await this.dayCacheService.read(userId, async () => {
            // Hold the same account row as zone writes before reading history.
            const settings = await this.settingsRepository.getSettingsByUserIdForUpdate(userId);
            return await this.getDayRecordLocked(userId, date, settings, forceUpdate);
        });
    }

    private async getDayRecordLocked(userId: number, date: DateTime, settings: Settings | null, forceUpdate: boolean = false): Promise<dayRecordType> {
        const timeline = await this.timezoneService.getTimeline(userId);
        const now = DateTime.now().toSeconds();
        const firstDay = await this.getFirstReportableDay(userId, timeline, now, settings);
        return await this.resolveDayRecord(userId, date, timeline.bounds(date.toISODate()!), now, timeline.dateAt(now), firstDay, forceUpdate);
    }

    async getDayRecordsForRange(userId: number, startDate: string, endDate: string): Promise<dayRecordType[]> {
        // Each missing day may cost a recompute, so the
        // range is bounded (hackathon security review S4): a 200-year range
        // used to be 73,000 reads in one request. Out of bounds answers like
        // an invalid date already does, with no records.
        const days = DateTime.fromISO(endDate, { zone: "utc" })
            .diff(DateTime.fromISO(startDate, { zone: "utc" }), "days").days + 1;
        if (!Number.isFinite(days) || days < 1 || days > MAX_RECORD_RANGE_DAYS) {
            return [];
        }

        return await this.dayCacheService.read(userId, async () => {
            // Hold the same account row as zone writes before reading history.
            const settings = await this.settingsRepository.getSettingsByUserIdForUpdate(userId);
            return await this.getDayRecordsForRangeLocked(userId, startDate, endDate, settings);
        });
    }

    private async getDayRecordsForRangeLocked(userId: number, startDate: string, endDate: string, settings: Settings | null): Promise<dayRecordType[]> {
        const timeline = await this.timezoneService.getTimeline(userId);
        const now = DateTime.now().toSeconds();
        const firstReportableDay = await this.getFirstReportableDay(userId, timeline, now, settings);

        const dayRecords: dayRecordType[] = [];

        // The response carries no dates, so clients match records to days by
        // position: it has to hold exactly one record per calendar date. Walk
        // the dates themselves, in UTC, which has no DST and no history. The
        // old walk compared local midnights against an end instant taken in
        // the zone in effect on the *last* day, so a range across a move to a
        // zone further east dropped its final day, and one across a move a
        // whole day west gained an extra one (#250).
        const dates: DateTime[] = [];
        const lastDate = DateTime.fromISO(endDate, { zone: "utc" });
        for (let date = DateTime.fromISO(startDate, { zone: "utc" }); date <= lastDate; date = date.plus({ days: 1 })) {
            dates.push(date);
        }

        const records = await this.dayRecordRepository.getDayRecordsByDates(userId, dates.map(date => date.toISODate()!));
        const byDate = new Map(records.map(record => [record.date, record]));
        const instances = await this.dayRecordRepository.getGoalInstancesForRecords(records.map(record => record.id));
        const byRecord = new Map<number, DayRecordGoalInstanceWithGoal[]>();
        for (const instance of instances) {
            const group = byRecord.get(instance.day_record_id) ?? [];
            group.push(instance);
            byRecord.set(instance.day_record_id, group);
        }

        const currentDate = timeline.dateAt(now);
        for (const date of dates) {
            const label = date.toISODate()!;
            const record = byDate.get(label) ?? null;
            dayRecords.push(await this.resolveDayRecord(
                userId, date, timeline.bounds(label), now, currentDate, firstReportableDay,
                false, record, record ? byRecord.get(record.id) ?? [] : [],
            ));
        }

        return dayRecords;
    }

    private async resolveDayRecord(
        userId: number,
        date: DateTime,
        bounds: DayBounds,
        now: number,
        currentDate: string,
        firstReportableDay: string | null,
        forceUpdate: boolean = false,
        prefetched?: DayRecord | null,
        instances?: DayRecordGoalInstanceWithGoal[],
    ): Promise<dayRecordType> {
        const record = prefetched === undefined
            ? await this.dayRecordRepository.getDayRecordByDate(userId, date.toISODate()!)
            : prefetched;
        // Compare ISO reporting labels in the account timeline, never date.toSeconds().
        if (date.toISODate()! > currentDate || bounds.dayStart === bounds.nextDayStart || this.isBeforeFirstEntry(date, firstReportableDay)) {
            await this.clearDayRecord(userId, record);
            return {
                totalPercentage: null,
                goalStatuses: [],
            };
        }

        if (date.toISODate() === currentDate) {
            await this.clearDayRecord(userId, record);
            return this.toDayRecord(await this.calculateDayRecord(userId, date, bounds, now));
        }
        if (forceUpdate || record == null || !Number.isFinite(Number(record.cached_percentage))) {
            await this.clearDayRecord(userId, record);
            return this.toDayRecord(await this.createOrUpdateDayRecord(userId, date, bounds, now));
        }
        const statuses = instances ?? await this.dayRecordRepository.getDayRecordGoalInstancesWithGoal(record.id);
        return this.cachedDayRecord(record, statuses, bounds);
    }

    /**
     * The first date that owns any of the account's time under its "Entry Day
     * Ownership" setting, or today's date when it has no entries.
     */
    private async getFirstReportableDay(userId: number, timeline: TimezoneTimeline, now: number, settings: Settings | null): Promise<string> {
        const first = await this.entryRepository.getFirstEntryTimes(userId);
        if (first == null) return timeline.dateAt(now);
        const fillType = entryFillTypeOf(settings);
        return firstOwnedDate(timeline, first, fillType);
    }

    /**
     * Whether the day predates the account's first entry, in which case it has
     * no percentage to report and is rendered like a future day rather than as
     * a 0% miss on goals that did not yet apply to anything.
     */
    private isBeforeFirstEntry(date: DateTime, firstReportableDay: string | null): boolean {
        const isoDate = date.toISODate();

        if (isoDate == null || firstReportableDay == null) {
            return false;
        }

        return isoDate < firstReportableDay;
    }

    private toDayRecord(calculated: CalculatedDayRecord): dayRecordType {
        // Keep uncached reads on the exact same `dayRecordType` shape as cached
        // reads (omitting `status`, `complete`, and `formattedDuration` from
        // `CalculatedDayPercentage`, API-15).
        return {
            totalPercentage: calculated.totalPercentage,
            goalStatuses: calculated.goalStatuses.map((status) => ({
                goalId: status.goalId,
                name: status.name,
                code: status.code,
                color: status.color,
                weight: status.weight,
                min: status.min,
                max: status.max,
                duration: status.duration,
                overrideId: status.overrideId,
                overrideReason: status.overrideReason,
                goalAddedUpdated: status.goalAddedUpdated,
            })),
        };
    }

    private cachedDayRecord(dayRecord: DayRecord, goalStatuses: DayRecordGoalInstanceWithGoal[], bounds: DayBounds): dayRecordType {
        // A goal is "added/updated" on this day if its active period began within
        // the day, taken as the half-open `[dayStart, nextDayStart)`.
        const { dayStart, nextDayStart } = bounds;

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
                    status.period_start != null && status.period_start >= dayStart && status.period_start < nextDayStart,
            })),
        };
    }

    private async createOrUpdateDayRecord(userId: number, date: DateTime, bounds: DayBounds, now: number): Promise<CalculatedDayRecord> {
        const validIsoDate = date.toISODate();

        if (validIsoDate == null)
            throw new Error("Invalid date");

        const newRecord = await this.calculateDayRecord(userId, date, bounds, now);

        if (!Number.isFinite(newRecord.totalPercentage)) throw new Error("Non-finite day score");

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

    private async clearDayRecord(userId: number, existingRecord: DayRecord | null): Promise<void> {
        if (existingRecord != null) {
            await this.dayRecordRepository.deleteDayRecordGoalInstances(existingRecord.id);
            await this.dayRecordRepository.deleteDayRecord(existingRecord.id, userId);
        }
    }

    private async calculateDayRecord(userId: number, date: DateTime, bounds: DayBounds, now: number): Promise<CalculatedDayRecord> {
        // The date is a calendar label; bounds carry its historical civil clock.
        // Only a day that has closed should mark an unmet goal as failed.
        return await this.percentageService.calculateDayPercentageFromRange(
            userId, date, bounds.dayStart, bounds.nextDayStart, now >= bounds.nextDayStart,
        );
    }
}
