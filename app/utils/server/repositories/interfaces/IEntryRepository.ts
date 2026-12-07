import type { Entry } from "~~/shared/types/repository/Entry";
import type { bucketTotalType } from "~~/shared/types/bucketTotal.interface";
import type { EntryMatchRule } from "~~/shared/types/entryMatchRule";

/** An entry joined with its (nullable) time bucket columns. */
export type EntryWithBucket = {
    id: number;
    start_time: number;
    end_time: number;
    description: string | null;
    time_bucket_id: number | null;
    time_bucket_name: string | null;
    time_bucket_code: string | null;
    time_bucket_color: string | null;
};

/** Filters for the custom entry search endpoint. */
export type EntrySearchFilters = {
    startTime: number;
    endTime: number;
    minDuration: number;
    /** Inclusive upper duration limit in seconds, or null for no maximum. */
    maxDuration: number | null;
    bucketIds: number[];
    description: string | null;
    tagIds: number[];
    /** How bucketIds and tagIds combine; an empty list drops its side of the rule. */
    matchRule: EntryMatchRule;
};

export interface IEntryRepository {

    getEntryById(entryId: number, userId: number): Promise<Entry | null>;

    getEntryByIdUnscoped(entryId: number): Promise<Entry | null>;

    /**
     * Entries overlapping `[startTime, endTime)`: `end_time > startTime` and
     * `start_time < endTime`. A superset of what any "Entry Day Ownership"
     * mode files under the range (`services/entryOwnership.ts`). With
     * `longerThan`, only entries whose whole length exceeds it.
     */
    getEntriesWithBucketOverlappingRange(
        userId: number,
        startTime: number,
        endTime: number,
        longerThan?: number,
    ): Promise<EntryWithBucket[]>;

    searchEntriesWithBucket(userId: number, filters: EntrySearchFilters): Promise<EntryWithBucket[]>;

    /**
     * Per-bucket seconds of the entries lying wholly inside `[rangeStart,
     * rangeEnd]` (`start_time >= rangeStart` and `end_time <= rangeEnd`),
     * which every ownership mode files under the range in full.
     */
    getBucketTotalsWithinRange(
        userId: number,
        rangeStart: number,
        rangeEnd: number,
    ): Promise<bucketTotalType[]>;

    /**
     * Entries overlapping `[rangeStart, rangeEnd)` that are not wholly inside
     * it: the complement of `getBucketTotalsWithinRange` among the overlapping
     * ones, whose share depends on the ownership mode.
     */
    getEntriesWithBucketCrossingRange(
        userId: number,
        rangeStart: number,
        rangeEnd: number,
    ): Promise<EntryWithBucket[]>;

    createEntry(entry: Omit<Entry, "id">): Promise<number>;

    getEntriesWithSameTimes(entry: Pick<Entry, "user_id" | "time_bucket_id" | "start_time" | "end_time">): Promise<Entry[]>;

    /**
     * With `expected`, writes only while the entry still has those times (one
     * conditional UPDATE), for an edit whose validity depends on them. Returns
     * the times the row holds after the write, which an edit leaving them out
     * may not have read, or null when no row was updated.
     */
    updateEntry(
        entryId: number,
        fields: Pick<Entry, "description" | "time_bucket_id"> & Partial<Pick<Entry, "start_time" | "end_time">>,
        expected?: Pick<Entry, "start_time" | "end_time">,
    ): Promise<Pick<Entry, "start_time" | "end_time"> | null>;

    deleteEntryById(entryId: number, userId: number): Promise<boolean>;

    deleteEntryByIdUnscoped(entryId: number): Promise<boolean>;

    deleteEntriesByUserId(userId: number): Promise<boolean>;

    /**
     * The earliest `start_time` and the earliest `end_time` the user has ever
     * logged (possibly of different entries), or null when they have no entries.
     */
    getFirstEntryTimes(userId: number): Promise<{ start: number; end: number } | null>;

    countEntriesByBucketId(bucketId: number, userId: number): Promise<number>;

    deleteEntriesByBucketId(bucketId: number, userId: number): Promise<boolean>;
}
