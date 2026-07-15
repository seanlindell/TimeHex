import type { Bucket } from "~~/shared/types/service/Bucket";
import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import type { BucketDeleteImpactView } from "~~/shared/types/view/BucketDeleteImpactView";

export interface IBucketService {
  getActiveBuckets(userId: number): Promise<Bucket[]>;

  getBucketTotals(userId: number, startTimestamp: number, endTimestamp: number): Promise<BucketTotalView[]>;

  getDeletedBuckets(userId: number): Promise<Bucket[]>;

  getBucketById(bucketId: number, userId: number): Promise<Bucket | null>;

  createBucket(userId: number, name: string, code: string, color: string): Promise<boolean>;

  updateBucket(bucketId: number, userId: number, name: string, code: string, color: string): Promise<boolean>;

  deleteBucket(bucketId: number, userId: number): Promise<boolean>;

  restoreBucket(bucketId: number, userId: number): Promise<boolean>;

  getDeleteImpact(bucketId: number, userId: number): Promise<BucketDeleteImpactView | null>;

  permanentlyDeleteBucket(bucketId: number, userId: number): Promise<boolean>;
}
