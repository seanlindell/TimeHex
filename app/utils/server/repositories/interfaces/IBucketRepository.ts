import type { Bucket } from "~~/shared/types/repository/Bucket";

export interface IBucketRepository {

    createBucket(bucket: Omit<Bucket, "id" | "deleted">): Promise<boolean>;

    getActiveBuckets(userId: number): Promise<Bucket[]>;

    getDeletedBuckets(userId: number): Promise<Bucket[]>;

    getBucketById(bucketId: number, userId: number): Promise<Bucket | null>;

    getBucketsByIds(bucketIds: number[], userId: number): Promise<Bucket[]>;

    getActiveBucketByCode(userId: number, code: string): Promise<Bucket | null>;

    getActiveBucketById(bucketId: number, userId: number): Promise<Bucket | null>;

    getBucketByIdUnscoped(bucketId: number): Promise<Bucket | null>;

    getBucketByCode(userId: number, code: string): Promise<Bucket | null>;

    /** Rewrites an active bucket; false when it is archived (soft-deleted) or gone. */
    updateBucket(bucketId: number, fields: Pick<Bucket, "name" | "code" | "color">): Promise<boolean>;

    softDeleteBucket(bucketId: number, userId: number): Promise<boolean>;

    restoreBucket(bucketId: number, userId: number): Promise<boolean>;

    deleteBucketById(bucketId: number, userId: number): Promise<boolean>;

    deleteBucketsByUserId(userId: number): Promise<boolean>;
}
