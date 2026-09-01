import type { Bucket } from "~~/shared/types/service/Bucket";
import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import type { BucketDeleteImpactView } from "~~/shared/types/view/BucketDeleteImpactView";
import type { WriteResult } from "./WriteResult";

export interface IBucketService {
  getActiveBuckets(userId: number): Promise<Bucket[]>;

  getBucketTotals(userId: number, startTimestamp: number, endTimestamp: number): Promise<BucketTotalView[]>;

  getDeletedBuckets(userId: number): Promise<Bucket[]>;

  getBucketById(bucketId: number, userId: number): Promise<Bucket | null>;

  /** Name, code and color are whatever the client posted; the service validates them. */
  createBucket(userId: number, name: unknown, code: unknown, color: unknown): Promise<WriteResult>;

  updateBucket(bucketId: number, userId: number, name: unknown, code: unknown, color: unknown): Promise<WriteResult>;

  deleteBucket(bucketId: number, userId: number): Promise<boolean>;

  restoreBucket(bucketId: number, userId: number): Promise<boolean>;

  getDeleteImpact(bucketId: number, userId: number): Promise<BucketDeleteImpactView | null>;

  permanentlyDeleteBucket(bucketId: number, userId: number): Promise<boolean>;
}
