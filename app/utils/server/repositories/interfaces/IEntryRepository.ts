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
     * Entries whose `end_time` falls in the half-open range
     * `[startTime, endTime)`. Both bounds matter: goal progress used an
     * unbounded "after" query, so an entry logged for a future date counted
     * towards today.
     */
    getEntriesByEndTimeRange(userId: number, startTime: number, endTime: number): Promise<Entry[]>;

    getEntriesWithBucketByEndTimeRange(
        userId: number,
        startTime: number,
        endTime: number,
        minDuration: number,
    ): Promise<EntryWithBucket[]>;

    getEntriesWithBucketOverlappingRange(
        userId: number,
        startTime: number,
        endTime: number,
    ): Promise<EntryWithBucket[]>;

    getEntriesWithBucketEndingBetween(userId: number, rangeStart: number, rangeEnd: number): Promise<EntryWithBucket[]>;

    /** Entries starting in the half-open range `[rangeStart, rangeEnd)`. */
    getEntriesWithBucketStartingBetween(userId: number, rangeStart: number, rangeEnd: number): Promise<EntryWithBucket[]>;

    searchEntriesWithBucket(userId: number, filters: EntrySearchFilters): Promise<EntryWithBucket[]>;

    getBucketTotalsByEndTimeRange(
        userId: number,
        startTimestamp: number,
        endTimestamp: number,
    ): Promise<bucketTotalType[]>;

    createEntry(entry: Omit<Entry, "id">): Promise<number>;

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

    /** The earliest `end_time` the user has ever logged, or null when they have no entries. */
    getFirstEntryEndTime(userId: number): Promise<number | null>;

    countEntriesByBucketId(bucketId: number, userId: number): Promise<number>;

    deleteEntriesByBucketId(bucketId: number, userId: number): Promise<boolean>;
}
