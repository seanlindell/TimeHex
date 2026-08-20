import type { Bucket } from "~~/shared/types/service/Bucket";
import type { Bucket as RepositoryBucket } from "~~/shared/types/repository/Bucket";
import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import type { BucketDeleteImpactView } from "~~/shared/types/view/BucketDeleteImpactView";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { IBucketService } from "./interfaces/IBucketService";
import { isHexColor } from "~~/shared/utils/color";

interface BucketServiceDependencies {
  bucketRepository: IBucketRepository;
  entryRepository: IEntryRepository;
  flowRepository: IFlowRepository;
  goalRepository: IGoalRepository;
  tagRepository: ITagRepository;
  dayRecordRepository: IDayRecordRepository;
  transactionManager: ITransactionManager;
}

export class BucketService implements IBucketService {

    private bucketRepository: IBucketRepository;
    private entryRepository: IEntryRepository;
    private flowRepository: IFlowRepository;
    private goalRepository: IGoalRepository;
    private tagRepository: ITagRepository;
    private dayRecordRepository: IDayRecordRepository;
    private transactionManager: ITransactionManager;

    constructor({ bucketRepository, entryRepository, flowRepository, goalRepository, tagRepository, dayRecordRepository, transactionManager }: BucketServiceDependencies) {
        this.bucketRepository = bucketRepository;
        this.entryRepository = entryRepository;
        this.flowRepository = flowRepository;
        this.goalRepository = goalRepository;
        this.tagRepository = tagRepository;
        this.dayRecordRepository = dayRecordRepository;
        this.transactionManager = transactionManager;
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

    // Colors reach a stylesheet unparsed, so their format is the server's
    // business rather than each client's: a value CSS cannot read is rejected
    // at the door instead of being stored and silently rendering as nothing.
    async createBucket(userId: number, name: string, code: string, color: string): Promise<boolean> {
        if (!isHexColor(color)) return false;

        return await this.bucketRepository.createBucket({
            name: name,
            code: code,
            color: color,
            user_id: userId,
        });
    }

    // The color already in the row is allowed back unchanged: rows written
    // before the format was checked are not rewritten, so a client that reads
    // one and posts it back alongside a new name is renaming, not writing a bad
    // color, and refusing it would strand the record.
    async updateBucket(bucketId: number, userId: number, name: string, code: string, color: string): Promise<boolean> {
        const existingBucket = await this.bucketRepository.getBucketByIdUnscoped(bucketId);
        if (existingBucket == null || existingBucket.user_id !== userId) return false;
        if (!isHexColor(color) && color !== existingBucket.color) return false;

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

    async getDeleteImpact(bucketId: number, userId: number): Promise<BucketDeleteImpactView | null> {
        const existingBucket = await this.bucketRepository.getBucketByIdUnscoped(bucketId);
        if (existingBucket == null || existingBucket.user_id !== userId || !existingBucket.deleted) return null;

        return {
            EntryCount: await this.entryRepository.countEntriesByBucketId(bucketId, userId),
        };
    }

    // Only soft-deleted buckets can be permanently deleted; everything that
    // references the bucket goes with it (entries and their tags, the running
    // flow if it uses the bucket, goal-bucket links). Cached day records may
    // include the deleted entries anywhere in history, so the user's day-record
    // cache is wiped wholesale and rebuilt lazily by getDayRecord.
    async permanentlyDeleteBucket(bucketId: number, userId: number): Promise<boolean> {
        const existingBucket = await this.bucketRepository.getBucketByIdUnscoped(bucketId);
        if (existingBucket == null || existingBucket.user_id !== userId || !existingBucket.deleted) return false;

        await this.transactionManager.run(async () => {
            // Deleting the bucket out from under a running flow is a flow
            // transition like any other, so it queues behind FlowService's
            // per-user lock instead of racing it. Reading the flow inside the
            // lock is the point: a `flow/new` committing between the read and
            // the delete would otherwise leave a flow pointing at a bucket row
            // that is about to disappear.
            await this.flowRepository.lockUserFlows(userId);
            const currentFlow = await this.flowRepository.getCurrentFlow(userId);

            await this.tagRepository.deleteEntryTagsByBucketId(bucketId, userId);
            await this.entryRepository.deleteEntriesByBucketId(bucketId, userId);

            if (currentFlow != null && currentFlow.time_bucket_id === bucketId) {
                await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);
                await this.flowRepository.deleteCurrentFlow(userId);
            }

            await this.goalRepository.deleteGoalBucketsByBucketId(bucketId);
            await this.dayRecordRepository.deleteDayRecordGoalInstancesByUserId(userId);
            await this.dayRecordRepository.deleteDayRecordsByUserId(userId);
            await this.bucketRepository.deleteBucketById(bucketId, userId);
        });

        return true;
    }
}
