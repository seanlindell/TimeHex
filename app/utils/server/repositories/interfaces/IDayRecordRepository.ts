import type { DayRecord } from "~~/shared/types/repository/DayRecord";
import type { DayRecordGoalInstance } from "~~/shared/types/repository/DayRecordGoalInstance";

/**
 * A cached day-record goal instance joined with its (nullable) goal columns and
 * the (nullable) one-off override active for the goal on the record's date.
 */
export type DayRecordGoalInstanceWithGoal = {
    goal_id: number;
    name: string | null;
    code: string | null;
    color: string | null;
    weight: string | null;
    min: number | null;
    max: number | null;
    duration: number;
    override_id: number | null;
    override_reason: string | null;
    /** Start of the goal's active period (epoch seconds) — the day it was added/updated. */
    period_start: number | null;
};

export interface IDayRecordRepository {
    lockUserCache(userId: number): Promise<void>;
    invalidateCache(userId: number, dates?: string[]): Promise<void>;

    getDayRecordsByDates(userId: number, dates: string[]): Promise<DayRecord[]>;

    getGoalInstancesForRecords(ids: number[]): Promise<(DayRecordGoalInstanceWithGoal & { day_record_id: number })[]>;

    getDayRecordByDate(userId: number, date: string): Promise<DayRecord | null>;

    createDayRecord(record: Omit<DayRecord, "id">): Promise<number>;

    createDayRecords(records: Omit<DayRecord, "id">[]): Promise<Pick<DayRecord, "id" | "date">[]>;

    deleteDayRecord(dayRecordId: number, userId: number): Promise<boolean>;

    getDayRecordGoalInstancesWithGoal(dayRecordId: number): Promise<DayRecordGoalInstanceWithGoal[]>;

    createDayRecordGoalInstances(instances: Omit<DayRecordGoalInstance, "id">[]): Promise<boolean>;

    deleteDayRecordGoalInstances(dayRecordId: number): Promise<boolean>;

    deleteDayRecordGoalInstancesByUserId(userId: number): Promise<boolean>;

    deleteDayRecordsByUserId(userId: number): Promise<boolean>;

    /** Deletes the account's cached days from `fromDate` through `toDate` (ISO dates, inclusive), goal instances first. */
    deleteDayRecordsBetween(userId: number, fromDate: string, toDate: string): Promise<void>;
}
