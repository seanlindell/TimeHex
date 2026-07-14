import { eq, and, gt, lt, asc, count, ilike, inArray, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { timeEntries, timeBuckets, entryTags } from "~~/shared/db/schema";
import type { IEntryRepository, EntryWithBucket, EntrySearchFilters } from "./interfaces/IEntryRepository";
import type { Entry } from "~~/shared/types/repository/Entry";
import type { bucketTotalType } from "~~/shared/types/bucketTotal.interface";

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

    async getEntriesAfterEndTime(userId: number, endTime: number): Promise<Entry[]> {
        return await getDb()
            .select()
            .from(timeEntries)
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    gt(timeEntries.end_time, endTime),
                ),
            );
    }

    async getEntriesWithBucketByEndTimeRange(
        userId: number,
        startTime: number,
        endTime: number,
        minDuration: number,
    ): Promise<EntryWithBucket[]> {
        return await getDb()
            .select(entryWithBucketColumns)
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    gt(timeEntries.end_time, startTime),
                    lt(timeEntries.end_time, endTime),
                    gt(sql`${timeEntries.end_time} - ${timeEntries.start_time}`, minDuration),
                ),
            )
            .orderBy(asc(timeEntries.start_time));
    }

    async getEntriesWithBucketOverlappingRange(
        userId: number,
        startTime: number,
        endTime: number,
    ): Promise<EntryWithBucket[]> {
        return await getDb()
            .select(entryWithBucketColumns)
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    gt(timeEntries.end_time, startTime),
                    lt(timeEntries.start_time, endTime),
                ),
            )
            .orderBy(asc(timeEntries.start_time));
    }

    async getEntriesWithBucketAfterEndTime(userId: number, endTime: number): Promise<EntryWithBucket[]> {
        return await getDb()
            .select(entryWithBucketColumns)
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    gt(timeEntries.end_time, endTime),
                ),
            )
            .orderBy(asc(timeEntries.start_time));
    }

    async getEntriesWithBucketAfterStartTime(userId: number, startTime: number): Promise<EntryWithBucket[]> {
        return await getDb()
            .select(entryWithBucketColumns)
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    gt(timeEntries.start_time, startTime),
                ),
            )
            .orderBy(asc(timeEntries.start_time));
    }

    async searchEntriesWithBucket(userId: number, filters: EntrySearchFilters): Promise<EntryWithBucket[]> {
        const conditions = [
            eq(timeEntries.user_id, userId),
            eq(timeBuckets.user_id, userId),
            gt(timeEntries.end_time, filters.startTime),
            lt(timeEntries.end_time, filters.endTime),
            gt(sql`${timeEntries.end_time} - ${timeEntries.start_time}`, filters.minDuration),
            lt(sql`${timeEntries.end_time} - ${timeEntries.start_time}`, filters.maxDuration),
        ];

        if (filters.bucketIds.length > 0) {
            conditions.push(inArray(timeEntries.time_bucket_id, filters.bucketIds));
        }
        if (filters.description) {
            conditions.push(ilike(timeEntries.description, `%${filters.description}%`));
        }
        if (filters.tagIds.length > 0) {
            conditions.push(inArray(entryTags.tag_id, filters.tagIds));
        }

        const query = getDb()
            .select(entryWithBucketColumns)
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .leftJoin(entryTags, eq(timeEntries.id, entryTags.entry_id))
            .where(and(...conditions))
            .groupBy(timeEntries.id, timeBuckets.id);

        if (filters.requireAllTags && filters.tagIds.length > 0) {
            // The join is already restricted to the requested tags, so an entry
            // carrying all of them yields exactly tagIds.length distinct rows.
            return await query
                .having(sql`COUNT(DISTINCT ${entryTags.tag_id}) = ${filters.tagIds.length}`)
                .orderBy(asc(timeEntries.start_time));
        }

        return await query.orderBy(asc(timeEntries.start_time));
    }

    async getBucketTotalsByEndTimeRange(
        userId: number,
        startTimestamp: number,
        endTimestamp: number,
    ): Promise<bucketTotalType[]> {
        return await getDb()
            .select({
                time_bucket_id: timeEntries.time_bucket_id,
                name: timeBuckets.name,
                code: timeBuckets.code,
                color: timeBuckets.color,
                totalDuration: sql<number>`SUM(${timeEntries.end_time} - ${timeEntries.start_time})`.as("total_duration"),
            })
            .from(timeEntries)
            .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
            .where(
                and(
                    eq(timeEntries.user_id, userId),
                    gt(timeEntries.end_time, startTimestamp),
                    lt(timeEntries.end_time, endTimestamp),
                ),
            )
            .groupBy(timeEntries.time_bucket_id, timeBuckets.name, timeBuckets.code, timeBuckets.color)
            .orderBy(timeBuckets.code);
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
        fields: Pick<Entry, "description" | "start_time" | "end_time" | "time_bucket_id">,
    ): Promise<boolean> {
        await getDb()
            .update(timeEntries)
            .set(fields)
            .where(eq(timeEntries.id, entryId));

        return true;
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
