import type { Bucket } from "~~/shared/types/service/Bucket";
import type { Bucket as RepositoryBucket } from "~~/shared/types/repository/Bucket";
import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IBucketService } from "./interfaces/IBucketService";

interface BucketServiceDependencies {
  bucketRepository: IBucketRepository;
  entryRepository: IEntryRepository;
}

export class BucketService implements IBucketService {

    private bucketRepository: IBucketRepository;
    private entryRepository: IEntryRepository;

    constructor({ bucketRepository, entryRepository }: BucketServiceDependencies) {
        this.bucketRepository = bucketRepository;
        this.entryRepository = entryRepository;
    }

    private toServiceModel(bucket: RepositoryBucket): Bucket {
        return {
            Id: bucket.id,
            Name: bucket.name,
            Code: bucket.code,
            Color: bucket.color,
            UserId: bucket.user_id,
            Deleted: bucket.deleted,
        };
    }

    async getBucketTotals(userId: number, startTimestamp: number, endTimestamp: number): Promise<BucketTotalView[]> {
        const totals = await this.entryRepository.getBucketTotalsByEndTimeRange(userId, startTimestamp, endTimestamp);

        return totals.map((total) => ({
            TimeBucketId: total.time_bucket_id,
            Name: total.name,
            Code: total.code,
            Color: total.color,
            TotalDuration: total.totalDuration,
        }));
    }

    async getActiveBuckets(userId: number): Promise<Bucket[]> {
        const buckets = await this.bucketRepository.getActiveBuckets(userId);
        return buckets.map((bucket) => this.toServiceModel(bucket));
    }

    async getDeletedBuckets(userId: number): Promise<Bucket[]> {
        const buckets = await this.bucketRepository.getDeletedBuckets(userId);
        return buckets.map((bucket) => this.toServiceModel(bucket));
    }

    async getBucketById(bucketId: number, userId: number): Promise<Bucket | null> {
        const bucket = await this.bucketRepository.getBucketById(bucketId, userId);
        return bucket == null ? null : this.toServiceModel(bucket);
    }

    async createBucket(userId: number, name: string, code: string, color: string): Promise<boolean> {
        return await this.bucketRepository.createBucket({
            name: name,
            code: code,
            color: color,
            user_id: userId,
        });
    }

    async updateBucket(bucketId: number, userId: number, name: string, code: string, color: string): Promise<boolean> {
        const existingBucket = await this.bucketRepository.getBucketByIdUnscoped(bucketId);
        if (existingBucket == null || existingBucket.user_id !== userId) return false;

        return await this.bucketRepository.updateBucket(bucketId, {
            name: name,
            code: code,
            color: color,
        });
    }

    async deleteBucket(bucketId: number, userId: number): Promise<boolean> {
        const existingBucket = await this.bucketRepository.getActiveBucketById(bucketId, userId);
        if (existingBucket == null) return false;

        return await this.bucketRepository.softDeleteBucket(bucketId, userId);
    }

    async restoreBucket(bucketId: number, userId: number): Promise<boolean> {
        const existingBucket = await this.bucketRepository.getBucketByIdUnscoped(bucketId);
        if (existingBucket == null || existingBucket.user_id !== userId || !existingBucket.deleted) return false;

        return await this.bucketRepository.restoreBucket(bucketId, userId);
    }
}
