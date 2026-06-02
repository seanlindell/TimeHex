import type { Bucket } from "~~/shared/types/service/Bucket";

export interface IBucketService {
  getActiveBuckets(userId: number): Promise<Bucket[]>;

  getDeletedBuckets(userId: number): Promise<Bucket[]>;

  getBucketById(bucketId: number, userId: number): Promise<Bucket | null>;

  createBucket(userId: number, name: string, code: string, color: string): Promise<boolean>;

  updateBucket(bucketId: number, userId: number, name: string, code: string, color: string): Promise<boolean>;

  deleteBucket(bucketId: number, userId: number): Promise<boolean>;
}
