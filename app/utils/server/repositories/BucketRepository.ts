import { eq, and, inArray } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { timeBuckets } from "~~/shared/db/schema";
import type { IBucketRepository } from "./interfaces/IBucketRepository";
import type { Bucket } from "~~/shared/types/repository/Bucket";

export class BucketRepository implements IBucketRepository {

    async createBucket(bucket: Omit<Bucket, "id" | "deleted">): Promise<boolean> {
        await getDb()
            .insert(timeBuckets)
            .values(bucket);

        return true;
    }

    async getActiveBuckets(userId: number): Promise<Bucket[]> {
        return await getDb()
            .select()
            .from(timeBuckets)
            .where(
                and(
                    eq(timeBuckets.user_id, userId),
                    eq(timeBuckets.deleted, false),
                ),
            )
            .orderBy(timeBuckets.code);
    }

    async getDeletedBuckets(userId: number): Promise<Bucket[]> {
        return await getDb()
            .select()
            .from(timeBuckets)
            .where(
                and(
                    eq(timeBuckets.user_id, userId),
                    eq(timeBuckets.deleted, true),
                ),
            )
            .orderBy(timeBuckets.code);
    }

    async getBucketById(bucketId: number, userId: number): Promise<Bucket | null> {
        const buckets = await getDb()
            .select()
            .from(timeBuckets)
            .where(
                and(
                    eq(timeBuckets.id, bucketId),
                    eq(timeBuckets.user_id, userId),
                ),
            );

        return buckets.length > 0 ? buckets[0]! : null;
    }

    async getBucketsByIds(bucketIds: number[], userId: number): Promise<Bucket[]> {
        if (bucketIds.length === 0) return [];

        return await getDb()
            .select()
            .from(timeBuckets)
            .where(
                and(
                    inArray(timeBuckets.id, bucketIds),
                    eq(timeBuckets.user_id, userId),
                ),
            );
    }

    async getActiveBucketById(bucketId: number, userId: number): Promise<Bucket | null> {
        const buckets = await getDb()
            .select()
            .from(timeBuckets)
            .where(
                and(
                    eq(timeBuckets.id, bucketId),
                    eq(timeBuckets.user_id, userId),
                    eq(timeBuckets.deleted, false),
                ),
            );

        return buckets.length > 0 ? buckets[0]! : null;
    }

    async getBucketByIdUnscoped(bucketId: number): Promise<Bucket | null> {
        const buckets = await getDb()
            .select()
            .from(timeBuckets)
            .where(eq(timeBuckets.id, bucketId));

        return buckets.length > 0 ? buckets[0]! : null;
    }

    async getBucketByCode(userId: number, code: string): Promise<Bucket | null> {
        const buckets = await getDb()
            .select()
            .from(timeBuckets)
            .where(
                and(
                    eq(timeBuckets.user_id, userId),
                    eq(timeBuckets.code, code),
                ),
            );

        return buckets.length > 0 ? buckets[0]! : null;
    }

    async getActiveBucketByCode(userId: number, code: string): Promise<Bucket | null> {
        const [bucket] = await getDb()
            .select()
            .from(timeBuckets)
            .where(and(eq(timeBuckets.user_id, userId), eq(timeBuckets.code, code), eq(timeBuckets.deleted, false)))
            .limit(1);

        return bucket ?? null;
    }

    /** Rewrites an active bucket; false when there is none (deleted, or archived since it was read). */
    async updateBucket(bucketId: number, fields: Pick<Bucket, "name" | "code" | "color">): Promise<boolean> {
        const updated = await getDb()
            .update(timeBuckets)
            .set(fields)
            .where(and(eq(timeBuckets.id, bucketId), eq(timeBuckets.deleted, false)))
            .returning({ id: timeBuckets.id });

        return updated.length > 0;
    }

    async deleteBucketsByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(timeBuckets)
            .where(eq(timeBuckets.user_id, userId));

        return true;
    }

    async softDeleteBucket(bucketId: number, userId: number): Promise<boolean> {
        await getDb()
            .update(timeBuckets)
            .set({ deleted: true })
            .where(
                and(
                    eq(timeBuckets.id, bucketId),
                    eq(timeBuckets.user_id, userId),
                    eq(timeBuckets.deleted, false),
                ),
            );

        return true;
    }

    async deleteBucketById(bucketId: number, userId: number): Promise<boolean> {
        await getDb()
            .delete(timeBuckets)
            .where(
                and(
                    eq(timeBuckets.id, bucketId),
                    eq(timeBuckets.user_id, userId),
                ),
            );

        return true;
    }

    async restoreBucket(bucketId: number, userId: number): Promise<boolean> {
        await getDb()
            .update(timeBuckets)
            .set({ deleted: false })
            .where(
                and(
                    eq(timeBuckets.id, bucketId),
                    eq(timeBuckets.user_id, userId),
                    eq(timeBuckets.deleted, true),
                ),
            );

        return true;
    }
}
