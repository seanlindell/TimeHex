import { eq, and, or, gt, gte, lt, lte, asc, count, min, ilike, inArray, sql, type SQL } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { timeEntries, timeBuckets, entryTags, LONG_ENTRY_SECONDS } from "~~/shared/db/schema";
import type { IEntryRepository, EntryWithBucket, EntrySearchFilters } from "./interfaces/IEntryRepository";
import type { Entry } from "~~/shared/types/repository/Entry";
import type { bucketTotalType } from "~~/shared/types/bucketTotal.interface";

/**
 * Which day owns an entry is the account's "Entry Day Ownership" setting, and
 * `app/utils/server/services/entryOwnership.ts` is the one place that applies
 * it. The reads below hand it candidates: every entry overlapping a range is a
 * superset of what any mode files under that range.
 *
 * Every range read is bounded on `(user_id, end_time)` at both ends, so a
 * report on an old date reads that date's rows rather than all newer history.
 * An entry no longer than LONG_ENTRY_SECONDS that overlaps `[start, end)`
 * ends before `end + LONG_ENTRY_SECONDS`; the long ones, which can end
 * anywhere later, come from their own small partial index.
 */

/** Matches the partial index's predicate exactly, so the planner can use it. */
const isLongEntry = sql`${timeEntries.end_time} - ${timeEntries.start_time} > ${sql.raw(String(LONG_ENTRY_SECONDS))}`;

/** Entries with an end in `(after, before)` and a start before `startsBefore`, long ones included. */
function endingBetween(after: number, before: number, startsBefore: number): SQL {
    return or(
        and(gt(timeEntries.end_time, after), lt(timeEntries.end_time, before), lt(timeEntries.start_time, startsBefore)),
        and(isLongEntry, gt(timeEntries.end_time, after), lt(timeEntries.start_time, startsBefore)),
    )!;
}

/** `end_time > rangeStart AND start_time < rangeEnd`, written so both indexes bound it. */
function overlapping(rangeStart: number, rangeEnd: number): SQL {
    return endingBetween(rangeStart, rangeEnd + LONG_ENTRY_SECONDS, rangeEnd);
}
const entryWithBucketColumns = {
    id: timeEntries.id,
    start_time: timeEntries.start_time,
    end_time: timeEntries.end_time,
    description: timeEntries.description,
    time_bucket_id: timeBuckets.id,
    time_bucket_name: timeBuckets.name,
    time_bucket_code: timeBuckets.code,
    time_bucket_color: timeBuckets.color,
};

export class EntryRepository implements IEntryRepository {

    async getEntriesWithSameTimes(entry: Pick<Entry, "user_id" | "time_bucket_id" | "start_time" | "end_time">): Promise<Entry[]> {
        return await getDb().select().from(timeEntries)
            .where(and(
                eq(timeEntries.user_id, entry.user_id),
                eq(timeEntries.time_bucket_id, entry.time_bucket_id),
                eq(timeEntries.start_time, entry.start_time),
                eq(timeEntries.end_time, entry.end_time),
            ))
            .orderBy(asc(timeEntries.id));
    }

    async getEntryById(entryId: number, userId: number): Promise<Entry | null> {
        const entry = await getDb()
            .select()
            .from(timeEntries)
            .where(
                and(
                    eq(timeEntries.id, entryId),
                    eq(timeEntries.user_id, userId),
                ),
            );

        return entry.length > 0 ? entry[0]! : null;
    }

    async getEntryByIdUnscoped(entryId: number): Promise<Entry | null> {
        const entry = await getDb()
            .select()
            .from(timeEntries)
            .where(eq(timeEntries.id, entryId));

        return entry.length > 0 ? entry[0]! : null;
    }

    async getEntriesWithBucketOverlappingRange(
        userId: number,
        startTime: number,
        endTime: number,
        longerThan: number = 0,
    ): Promise<EntryWithBucket[]> {
        return await getDb()
            .select(entryWithBucketColumns)
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    overlapping(startTime, endTime),
                    // Every entry is longer than 0 (a check constraint), so
                    // the default leaves the condition out.
                    longerThan > 0 ? gt(sql`${timeEntries.end_time} - ${timeEntries.start_time}`, longerThan) : undefined,
                ),
            )
            .orderBy(asc(timeEntries.start_time));
    }

    async searchEntriesWithBucket(userId: number, filters: EntrySearchFilters): Promise<EntryWithBucket[]> {
        const durationSeconds = sql`${timeEntries.end_time} - ${timeEntries.start_time}`;
        const conditions: SQL[] = [
            eq(timeEntries.user_id, userId),
            eq(timeBuckets.user_id, userId),
            // Matches the `(rangeStart, rangeEnd]` end-time convention used by
            // every other read above, so consecutive periods tile cleanly and
            // an entry ending at the upper bound is included.
            gt(timeEntries.end_time, filters.startTime),
            lte(timeEntries.end_time, filters.endTime),
            gte(durationSeconds, filters.minDuration),
        ];

        if (filters.maxDuration != null) {
            conditions.push(lte(durationSeconds, filters.maxDuration));
        }

        if (filters.description) {
            // Escape PostgreSQL LIKE metacharacters (`\`, `%`, `_`) so the
            // filter is a literal case-insensitive substring match.
            const escaped = filters.description.replace(/[\\%_]/g, "\\$&");
            conditions.push(ilike(timeEntries.description, `%${escaped}%`));
        }

        const uniqueBucketIds = [...new Set(filters.bucketIds)];
        const bucketCondition = uniqueBucketIds.length > 0
            ? inArray(timeEntries.time_bucket_id, uniqueBucketIds)
            : undefined;

        const uniqueTagIds = [...new Set(filters.tagIds)];
        let tagCondition: SQL | undefined;
        if (uniqueTagIds.length > 0) {
            // Find the matching entry ids once, including when a bucket can
            // satisfy the rule independently. Duplicate links count only once.
            const matches = getDb()
                .select({ entryId: entryTags.entry_id })
                .from(entryTags)
                .where(inArray(entryTags.tag_id, uniqueTagIds));
            const anyTag = filters.matchRule === "bucket_or_any_tags" || filters.matchRule === "bucket_and_any_tags";
            tagCondition = inArray(timeEntries.id, anyTag || uniqueTagIds.length === 1
                ? matches
                : matches.groupBy(entryTags.entry_id).having(sql`COUNT(DISTINCT ${entryTags.tag_id}) = ${uniqueTagIds.length}`));
        }

        // An empty bucket or tag list drops its side of the rule entirely.
        if (bucketCondition && tagCondition) {
            conditions.push(
                filters.matchRule === "bucket_or_all_tags" || filters.matchRule === "bucket_or_any_tags"
                    ? or(bucketCondition, tagCondition)!
                    : and(bucketCondition, tagCondition)!,
            );
        }
        else if (bucketCondition) {
            conditions.push(bucketCondition);
        }
        else if (tagCondition) {
            conditions.push(tagCondition);
        }

        return await getDb()
            .select(entryWithBucketColumns)
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .where(and(...conditions))
            .orderBy(asc(timeEntries.start_time));
    }

    async getBucketTotalsWithinRange(
        userId: number,
        rangeStart: number,
        rangeEnd: number,
    ): Promise<bucketTotalType[]> {
        const totals = await getDb()
            .select({
                time_bucket_id: timeEntries.time_bucket_id,
                name: timeBuckets.name,
                code: timeBuckets.code,
                color: timeBuckets.color,
                totalDuration: sql<string>`SUM(${timeEntries.end_time} - ${timeEntries.start_time})`.as("total_duration"),
            })
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    // Implied by the start bound, since every entry ends after
                    // it starts; stated so the end_time index bounds the scan.
                    gt(timeEntries.end_time, rangeStart),
                    lte(timeEntries.end_time, rangeEnd),
                    gte(timeEntries.start_time, rangeStart),
                ),
            )
            .groupBy(timeEntries.time_bucket_id, timeBuckets.name, timeBuckets.code, timeBuckets.color)
            .orderBy(timeBuckets.code);

        // SUM() over a bigint is itself a bigint, which the driver hands back as
        // a string. `bucketTotalType.totalDuration` is a number and the value
        // goes out over the API as one (`BucketTotalView.TotalDuration`), so the
        // conversion belongs here — same reason `getFirstEntryTimes` does it.
        return totals.map((total) => ({ ...total, totalDuration: Number(total.totalDuration) }));
    }

    async getEntriesWithBucketCrossingRange(
        userId: number,
        rangeStart: number,
        rangeEnd: number,
    ): Promise<EntryWithBucket[]> {
        return await getDb()
            .select(entryWithBucketColumns)
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    or(
                        // Crossing the start: began before it and ends after it.
                        endingBetween(rangeStart, rangeStart + LONG_ENTRY_SECONDS, rangeStart),
                        // Crossing the end: began before it and ends after it.
                        endingBetween(rangeEnd, rangeEnd + LONG_ENTRY_SECONDS, rangeEnd),
                    ),
                ),
            )
            .orderBy(asc(timeEntries.start_time));
    }

    async createEntry(entry: Omit<Entry, "id">): Promise<number> {
        const inserted = await getDb()
            .insert(timeEntries)
            .values(entry)
            .returning({ id: timeEntries.id });

        return inserted[0]!.id;
    }

    async updateEntry(
        entryId: number,
        fields: Pick<Entry, "description" | "time_bucket_id"> & Partial<Pick<Entry, "start_time" | "end_time">>,
        expected?: Pick<Entry, "start_time" | "end_time">,
    ): Promise<Pick<Entry, "start_time" | "end_time"> | null> {
        const timesUnchanged = expected === undefined
            ? []
            : [eq(timeEntries.start_time, expected.start_time), eq(timeEntries.end_time, expected.end_time)];
        const updated = await getDb()
            .update(timeEntries)
            .set(fields)
            .where(and(eq(timeEntries.id, entryId), ...timesUnchanged))
            .returning({ start_time: timeEntries.start_time, end_time: timeEntries.end_time });

        return updated[0] ?? null;
    }

    async deleteEntryById(entryId: number, userId: number): Promise<boolean> {
        await getDb()
            .delete(timeEntries)
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    eq(timeEntries.id, entryId),
                ),
            );

        return true;
    }

    async deleteEntryByIdUnscoped(entryId: number): Promise<boolean> {
        await getDb()
            .delete(timeEntries)
            .where(eq(timeEntries.id, entryId));

        return true;
    }

    async deleteEntriesByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(timeEntries)
            .where(eq(timeEntries.user_id, userId));

        return true;
    }

    async getFirstEntryTimes(userId: number): Promise<{ start: number; end: number } | null> {
        // The earliest end is the first row of the end_time index.
        const firstEnd = await getDb()
            .select({ value: min(timeEntries.end_time) })
            .from(timeEntries)
            .where(eq(timeEntries.user_id, userId));

        // MIN() of a bigint comes back from the driver as a string.
        const end = firstEnd[0]?.value == null ? null : Number(firstEnd[0].value);
        if (end == null) return null;

        // The entry that starts first ends no later than its start plus its
        // length, so unless it is long it ends before `end + LONG_ENTRY_SECONDS`
        // (it starts no later than the first-ending entry, which ends at `end`).
        const firstStart = await getDb()
            .select({ value: min(timeEntries.start_time) })
            .from(timeEntries)
            .where(and(eq(timeEntries.user_id, userId), or(lt(timeEntries.end_time, end + LONG_ENTRY_SECONDS), isLongEntry)));

        return { start: Number(firstStart[0]!.value), end };
    }

    async countEntriesByBucketId(bucketId: number, userId: number): Promise<number> {
        const result = await getDb()
            .select({ value: count() })
            .from(timeEntries)
            .where(
                and(
                    eq(timeEntries.time_bucket_id, bucketId),
                    eq(timeEntries.user_id, userId),
                ),
            );

        return result[0]!.value;
    }

    async deleteEntriesByBucketId(bucketId: number, userId: number): Promise<boolean> {
        await getDb()
            .delete(timeEntries)
            .where(
                and(
                    eq(timeEntries.time_bucket_id, bucketId),
                    eq(timeEntries.user_id, userId),
                ),
            );

        return true;
    }
}
