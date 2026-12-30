import type { DayCacheService } from "./DayCacheService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import { DateTime } from "luxon";
import type { IDayRecordService } from "./interfaces/IDayRecordService";
import type {
    IPercentageService,
    CalculatedDayPercentage,
    DayCalculationTarget,
    WatchDayPercentage,
} from "./interfaces/IPercentageService";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { DayRecord } from "~~/shared/types/repository/DayRecord";
import type { Settings } from "~~/shared/types/repository/Settings";
import type { IDayRecordRepository, DayRecordGoalInstanceWithGoal } from "../repositories/interfaces/IDayRecordRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { dayRecordType } from "~~/shared/types/dayRecord.interface";
import type { DayBounds, TimezoneTimeline } from "./timezoneTimeline";
import { entryFillTypeOf, firstOwnedDate } from "./entryOwnership";
import { dayPercentageParts, finitePercentage, finiteWeight, isPercentageCalculationType } from "../dayPercentageMath";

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
        const now = Math.floor(DateTime.now().toSeconds());
        const firstDay = await this.getFirstReportableDay(userId, timeline, now, settings);
        return await this.resolveDayRecord(userId, date, timeline.bounds(date.toISODate()!), now, timeline.dateAt(now), firstDay, settings, forceUpdate);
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

    async getRecentDayPercentages(userId: number): Promise<WatchDayPercentage[]> {
        return await this.dayCacheService.read(userId, async () => {
            const settings = await this.settingsRepository.getSettingsByUserIdForUpdate(userId);
            const timeline = await this.timezoneService.getTimeline(userId);
            const now = Math.floor(DateTime.now().toSeconds());
            const currentDate = timeline.dateAt(now);
            const today = DateTime.fromISO(currentDate, { zone: "utc" });
            const firstReportableDay = await this.getFirstReportableDay(userId, timeline, now, settings);

            const dates: DateTime[] = [];
            for (let i = 6; i >= 0; i--) {
                dates.push(today.minus({ days: i }));
            }

            const pastLabels = dates.slice(0, 6).map((date) => date.toISODate()!);
            const records = await this.dayRecordRepository.getDayRecordsByDates(userId, pastLabels);
            const byDate = new Map(records.map((record) => [record.date, record]));

            const cachedRecordIds: number[] = [];
            const toCalculate: { index: number; label: string; persist: boolean; target: DayCalculationTarget }[] = [];
            const resolvedPercentages: (number | null)[] = Array.from({ length: dates.length }, () => null);
            const cachedIndices: { index: number; recordId: number }[] = [];

            for (let index = 0; index < dates.length; index++) {
                const date = dates[index]!;
                const label = date.toISODate()!;
                const bounds = timeline.bounds(label);
                const record = byDate.get(label) ?? null;

                if (bounds.dayStart === bounds.nextDayStart) {
                    await this.clearDayRecord(userId, record);
                    resolvedPercentages[index] = 0;
                    continue;
                }

                if (label === currentDate) {
                    await this.clearDayRecord(userId, record);
                    toCalculate.push({
                        index,
                        label,
                        persist: false,
                        target: { date, dayStart: bounds.dayStart, nextDayStart: bounds.nextDayStart, markIncompleteAsFail: false },
                    });
                    continue;
                }

                // Days before the first entry stay uncached (so a month report
                // keeps them blank), but are still scored in memory so an
                // account with a maximum-only goal and no entries keeps its
                // exact 100% watch score rather than turning into 0%.
                if (this.isBeforeFirstEntry(date, firstReportableDay)) {
                    await this.clearDayRecord(userId, record);
                    toCalculate.push({
                        index,
                        label,
                        persist: false,
                        target: { date, dayStart: bounds.dayStart, nextDayStart: bounds.nextDayStart, markIncompleteAsFail: true },
                    });
                    continue;
                }

                if (record != null && Number.isFinite(Number(record.cached_percentage))) {
                    cachedRecordIds.push(record.id);
                    cachedIndices.push({ index, recordId: record.id });
                    continue;
                }

                await this.clearDayRecord(userId, record);
                toCalculate.push({
                    index,
                    label,
                    persist: true,
                    target: { date, dayStart: bounds.dayStart, nextDayStart: bounds.nextDayStart, markIncompleteAsFail: true },
                });
            }

            if (cachedRecordIds.length > 0) {
                // Recomputing from cached goal instances avoids double-rounding
                // `cached_percentage` (stored at 2 decimals, formatted at 0),
                // e.g. 49.49625% → 49.50 → 50% instead of 49%. Note: this
                // relies on each goal row having one `time_goal_periods` row,
                // matching the assumption in `getGoalInstancesForRecords`.
                const instances = await this.dayRecordRepository.getGoalInstancesForRecords(cachedRecordIds);
                const byRecord = new Map<number, DayRecordGoalInstanceWithGoal[]>();
                for (const instance of instances) {
                    const group = byRecord.get(instance.day_record_id) ?? [];
                    group.push(instance);
                    byRecord.set(instance.day_record_id, group);
                }

                for (const { index, recordId } of cachedIndices) {
                    resolvedPercentages[index] = percentageFromCachedInstances(byRecord.get(recordId) ?? [], settings);
                }
            }

            if (toCalculate.length > 0) {
                const calculated = await this.percentageService.calculateDayPercentages(
                    userId,
                    toCalculate.map((item) => item.target),
                    { settings, now },
                );

                const toPersist: { date: string; calculated: CalculatedDayRecord }[] = [];
                for (let i = 0; i < toCalculate.length; i++) {
                    const item = toCalculate[i]!;
                    const result = calculated[i]!;
                    resolvedPercentages[item.index] = result.totalPercentage;
                    if (item.persist) {
                        toPersist.push({ date: item.label, calculated: result });
                    }
                }

                await this.persistDayRecords(userId, toPersist);
            }

            return dates.map((day, index) => ({
                date: day.toFormat("MM/dd"),
                day: day.toFormat("ccc"),
                percentage: (resolvedPercentages[index] ?? 0).toFixed(0) + "%",
            }));
        });
    }

    private async getDayRecordsForRangeLocked(userId: number, startDate: string, endDate: string, settings: Settings | null): Promise<dayRecordType[]> {
        const timeline = await this.timezoneService.getTimeline(userId);
        const now = Math.floor(DateTime.now().toSeconds());
        const firstReportableDay = await this.getFirstReportableDay(userId, timeline, now, settings);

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
        const dayRecords: (dayRecordType | null)[] = Array.from({ length: dates.length }, () => null);
        const toCalculate: { index: number; label: string; persist: boolean; target: DayCalculationTarget }[] = [];

        for (let index = 0; index < dates.length; index++) {
            const date = dates[index]!;
            const label = date.toISODate()!;
            const bounds = timeline.bounds(label);
            const record = byDate.get(label) ?? null;

            // Compare ISO reporting labels in the account timeline, never date.toSeconds().
            if (label > currentDate || bounds.dayStart === bounds.nextDayStart || this.isBeforeFirstEntry(date, firstReportableDay)) {
                await this.clearDayRecord(userId, record);
                dayRecords[index] = {
                    totalPercentage: null,
                    goalStatuses: [],
                };
                continue;
            }

            if (label === currentDate) {
                await this.clearDayRecord(userId, record);
                toCalculate.push({
                    index,
                    label,
                    persist: false,
                    target: { date, dayStart: bounds.dayStart, nextDayStart: bounds.nextDayStart, markIncompleteAsFail: false },
                });
                continue;
            }

            if (record == null || !Number.isFinite(Number(record.cached_percentage))) {
                await this.clearDayRecord(userId, record);
                toCalculate.push({
                    index,
                    label,
                    persist: true,
                    target: { date, dayStart: bounds.dayStart, nextDayStart: bounds.nextDayStart, markIncompleteAsFail: true },
                });
                continue;
            }

            dayRecords[index] = this.cachedDayRecord(record, byRecord.get(record.id) ?? [], bounds);
        }

        if (toCalculate.length > 0) {
            const calculated = await this.percentageService.calculateDayPercentages(
                userId,
                toCalculate.map((item) => item.target),
                { settings, now },
            );

            const toPersist: { date: string; calculated: CalculatedDayRecord }[] = [];
            for (let i = 0; i < toCalculate.length; i++) {
                const item = toCalculate[i]!;
                const result = calculated[i]!;
                dayRecords[item.index] = this.toDayRecord(result);
                if (item.persist) {
                    toPersist.push({ date: item.label, calculated: result });
                }
            }

            await this.persistDayRecords(userId, toPersist);
        }

        return dayRecords as dayRecordType[];
    }

    private async resolveDayRecord(
        userId: number,
        date: DateTime,
        bounds: DayBounds,
        now: number,
        currentDate: string,
        firstReportableDay: string | null,
        settings: Settings | null,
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
            return this.toDayRecord(await this.calculateDayRecord(userId, date, bounds, now, settings));
        }
        if (forceUpdate || record == null || !Number.isFinite(Number(record.cached_percentage))) {
            await this.clearDayRecord(userId, record);
            return this.toDayRecord(await this.createOrUpdateDayRecord(userId, date, bounds, now, settings));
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

    private async persistDayRecords(
        userId: number,
        entries: readonly { date: string; calculated: CalculatedDayRecord }[],
    ): Promise<void> {
        if (entries.length === 0) return;

        for (const { calculated } of entries) {
            if (!Number.isFinite(calculated.totalPercentage)) throw new Error("Non-finite day score");
        }

        const updatedAt = DateTime.now().toISO({ includeOffset: false }) ?? "";
        const inserted = await this.dayRecordRepository.createDayRecords(
            entries.map(({ date, calculated }) => ({
                user_id: userId,
                date,
                cached_percentage: calculated.totalPercentage.toFixed(2),
                last_updated: updatedAt,
            })),
        );

        const idByDate = new Map(inserted.map((row) => [row.date, row.id]));
        const instances = entries.flatMap(({ date, calculated }) => {
            const dayRecordId = idByDate.get(date);
            if (dayRecordId == null) throw new Error(`Missing inserted day record for ${date}`);
            return calculated.goalStatuses.map((goalStatus) => ({
                day_record_id: dayRecordId,
                time_goal_id: goalStatus.goalId,
                last_updated: updatedAt,
                duration: goalStatus.duration,
                cached_time_minimum: goalStatus.min,
                cached_time_maximum: goalStatus.max,
            }));
        });

        await this.dayRecordRepository.createDayRecordGoalInstances(instances);
    }

    private async createOrUpdateDayRecord(userId: number, date: DateTime, bounds: DayBounds, now: number, settings: Settings | null): Promise<CalculatedDayRecord> {
        const validIsoDate = date.toISODate();

        if (validIsoDate == null)
            throw new Error("Invalid date");

        const newRecord = await this.calculateDayRecord(userId, date, bounds, now, settings);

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

    private async calculateDayRecord(userId: number, date: DateTime, bounds: DayBounds, now: number, settings: Settings | null): Promise<CalculatedDayRecord> {
        // The date is a calendar label; bounds carry its historical civil clock.
        // Only a day that has closed should mark an unmet goal as failed.
        return await this.percentageService.calculateDayPercentageFromRange(
            userId, date, bounds.dayStart, bounds.nextDayStart, now >= bounds.nextDayStart, { settings, now },
        );
    }
}

/**
 * Unrounded percentage from cached goal instances, sorted by `goal_id` to match
 * the live goal query order (`ORDER BY time_goals.id`).
 */
function percentageFromCachedInstances(
    instances: readonly DayRecordGoalInstanceWithGoal[],
    settings: Settings | null,
): number {
    const calculationType = settings?.goal_percentage_calculation_type;
    if (instances.length === 0 || !isPercentageCalculationType(calculationType)) return 0;

    const sorted = [...instances].sort((a, b) => a.goal_id - b.goal_id);
    const { numerator, denominator } = dayPercentageParts(
        sorted.map((status) => ({
            duration: status.duration,
            min: status.min,
            max: status.max,
            weight: finiteWeight(status.weight ?? 0),
        })),
        calculationType,
    );
    return finitePercentage(numerator, denominator);
}
