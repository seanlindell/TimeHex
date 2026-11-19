import { DateTime } from "luxon";
import type { IDayRecordService } from "./interfaces/IDayRecordService";
import type { IPercentageService, CalculatedDayPercentage } from "./interfaces/IPercentageService";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { dayRecordType } from "~~/shared/types/dayRecord.interface";
import getMultiTimezoneDayTimeStamps from "../../getMultiTimezoneDayTimeStamps";
import { DEFAULT_TIMEZONE_NAME } from "./TimezoneService";

interface DayRecordServiceDependencies {
  percentageService: IPercentageService;
  timezoneService: ITimezoneService;
  settingsRepository: ISettingsRepository;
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

    private percentageService: IPercentageService;
    private timezoneService: ITimezoneService;
    private settingsRepository: ISettingsRepository;
    private dayRecordRepository: IDayRecordRepository;
    private entryRepository: IEntryRepository;

    constructor({ percentageService, timezoneService, settingsRepository, dayRecordRepository, entryRepository }: DayRecordServiceDependencies) {
        this.percentageService = percentageService;
        this.timezoneService = timezoneService;
        this.settingsRepository = settingsRepository;
        this.dayRecordRepository = dayRecordRepository;
        this.entryRepository = entryRepository;
    }

    async getDayRecord(userId: number, date: DateTime, forceUpdate: boolean = false): Promise<dayRecordType> {
        const now = await this.getUserNow(userId);

        return await this.resolveDayRecord(userId, date, now, await this.getFirstReportableDay(userId, now), forceUpdate);
    }

    async getDayRecordsForRange(userId: number, startDate: string, endDate: string): Promise<dayRecordType[]> {
        // Each day costs at least one query and may cost a recompute, so the
        // range is bounded (hackathon security review S4): a 200-year range
        // used to be 73,000 reads in one request. Out of bounds answers like
        // an invalid date already does, with no records.
        const days = DateTime.fromISO(endDate, { zone: "utc" })
            .diff(DateTime.fromISO(startDate, { zone: "utc" }), "days").days + 1;
        if (!Number.isFinite(days) || days < 1 || days > MAX_RECORD_RANGE_DAYS) {
            return [];
        }

        const startTimezones = await this.timezoneService.getTimezonesForDay(userId, startDate);
        const dayZone = startTimezones.StartTimeZoneName;

        // Resolved once for the whole range rather than per day: both are the
        // same answer for every day in it, and a month grid asks for 42.
        const now = await this.getUserNow(userId);
        const firstReportableDay = await this.getFirstReportableDay(userId, now);

        const dayRecords: dayRecordType[] = [];

        // The response carries no dates, so clients match records to days by
        // position: it has to hold exactly one record per calendar date. Walk
        // the dates themselves, in UTC, which has no DST and no history. The
        // old walk compared local midnights against an end instant taken in
        // the zone in effect on the *last* day, so a range across a move to a
        // zone further east dropped its final day, and one across a move a
        // whole day west gained an extra one (#250).
        const lastDate = DateTime.fromISO(endDate, { zone: "utc" });
        for (let date = DateTime.fromISO(startDate, { zone: "utc" }); date <= lastDate; date = date.plus({ days: 1 })) {
            const day = DateTime.fromObject({ year: date.year, month: date.month, day: date.day }, { zone: dayZone });
            dayRecords.push(await this.resolveDayRecord(userId, day, now, firstReportableDay));
        }

        return dayRecords;
    }

    async invalidateDayRecords(userId: number, fromDate: string, toDate: string): Promise<void> {
        await this.dayRecordRepository.deleteDayRecordsBetween(userId, fromDate, toDate);
    }

    private async resolveDayRecord(
        userId: number,
        date: DateTime,
        now: DateTime,
        firstReportableDay: string | null,
        forceUpdate: boolean = false,
    ): Promise<dayRecordType> {
        if (date.startOf("day") > now || this.isBeforeFirstEntry(date, firstReportableDay)) {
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

    /** Now, in the account's timezone — the reference point for past/today/future. */
    private async getUserNow(userId: number): Promise<DateTime> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        return DateTime.now().setZone(userTimezone?.timezoneName ?? DEFAULT_TIMEZONE_NAME);
    }

    /**
     * The first day this account has anything to report on: the day its
     * earliest entry landed in.
     *
     * Keyed off `end_time` rather than `start_time` because that is what
     * decides which day an entry counts towards — an entry running through
     * midnight is scored against the day it *ended* on, so the day it began on
     * still has nothing in it.
     *
     * An account with no entries at all falls back to today, which leaves the
     * whole past blank while still letting today's number tick along as the
     * first entry gets logged.
     */
    private async getFirstReportableDay(userId: number, now: DateTime): Promise<string | null> {
        const firstEntryEnd = await this.entryRepository.getFirstEntryEndTime(userId);

        if (firstEntryEnd == null) {
            return now.toISODate();
        }

        // Bucketed with the zone in effect when that entry ended, which is the
        // zone calculateDayRecord() draws the same day's boundaries with. Read
        // in the account's *current* zone instead, the cutoff slides across
        // midnight for anyone who has since travelled, blanking — and deleting
        // the cache for — the very day their first entry landed on.
        const zoneName = await this.timezoneService.getTimezoneNameAt(userId, firstEntryEnd);
        const endedAt = DateTime.fromSeconds(firstEntryEnd, { zone: zoneName });

        // Midnight belongs to the day it opens, so an entry ending exactly then
        // finished in the day that just closed — the same rule the entry queries
        // attribute by, and the day this one is therefore reportable on. Taking
        // the raw ISO date would name the following day and blank the day the
        // entry actually counts towards, cache and all.
        const owningDay = endedAt.equals(endedAt.startOf("day")) ? endedAt.minus({ days: 1 }) : endedAt;

        return owningDay.toISODate();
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

    private async getCachedDayRecord(userId: number, date: DateTime): Promise<dayRecordType> {
        const dayRecord = await this.dayRecordRepository.getDayRecordByDate(userId, date.toISODate() ?? "");

        if (dayRecord == null) {
            return {
                totalPercentage: null,
                goalStatuses: [],
            };
        }

        const goalStatuses = await this.dayRecordRepository.getDayRecordGoalInstancesWithGoal(dayRecord.id);

        // A goal is "added/updated" on this day if its active period began within
        // the day, taken as the half-open `[dayStart, nextDayStart)`.
        const dayStart = date.startOf("day").toSeconds();
        const nextDayStart = date.startOf("day").plus({ days: 1 }).toSeconds();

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

        const { dayStart, nextDayStart } = getMultiTimezoneDayTimeStamps(date, timezones.StartTimeZoneName, timezones.EndTimeZoneName);

        const markIncompleteAsFail =
            date.setZone(timezones.EndTimeZoneName).endOf("day") > DateTime.now().setZone(timezones.EndTimeZoneName).startOf("day");

        return await this.percentageService.calculateDayPercentageFromRange(userId, date, dayStart, nextDayStart, markIncompleteAsFail);
    }
}
