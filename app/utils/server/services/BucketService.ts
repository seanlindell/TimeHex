import type { DayCacheService } from "./DayCacheService";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { Bucket as RepositoryBucket } from "~~/shared/types/repository/Bucket";
import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import type { BucketDeleteImpactView } from "~~/shared/types/view/BucketDeleteImpactView";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IGoalRepository } from "../repositories/interfaces/IGoalRepository";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { IBucketService } from "./interfaces/IBucketService";
import type { IPushService } from "./interfaces/IPushService";
import type { WriteResult } from "./interfaces/WriteResult";
import { validateCatalogIdentity } from "~~/shared/utils/catalogValidation";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";
import { entryFillTypeOf, ownedSeconds } from "./entryOwnership";

interface BucketServiceDependencies {
  dayCacheService: DayCacheService;
  bucketRepository: IBucketRepository;
  entryRepository: IEntryRepository;
  flowRepository: IFlowRepository;
  goalRepository: IGoalRepository;
  tagRepository: ITagRepository;
  settingsRepository: ISettingsRepository;
  pushService: IPushService;

  transactionManager: ITransactionManager;
}

const BUCKET_ARCHIVED_ERROR = "This bucket was deleted, perhaps on another device. Restore it before editing it.";

export class BucketService implements IBucketService {

    private bucketRepository: IBucketRepository;
    private entryRepository: IEntryRepository;
    private flowRepository: IFlowRepository;
    private goalRepository: IGoalRepository;
    private tagRepository: ITagRepository;
    private settingsRepository: ISettingsRepository;
    private pushService: IPushService;

    private transactionManager: ITransactionManager;

    private dayCacheService: DayCacheService;

    constructor({ dayCacheService, bucketRepository, entryRepository, flowRepository, goalRepository, tagRepository, settingsRepository, pushService, transactionManager }: BucketServiceDependencies) {
        this.dayCacheService = dayCacheService;
        this.bucketRepository = bucketRepository;
        this.entryRepository = entryRepository;
        this.flowRepository = flowRepository;
        this.goalRepository = goalRepository;
        this.tagRepository = tagRepository;
        this.settingsRepository = settingsRepository;
        this.pushService = pushService;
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
        // An entry lying wholly inside the range is the range's in every
        // ownership mode, so those are summed in SQL. Only an entry crossing
        // one of the range's edges depends on the account's "Entry Day
        // Ownership" setting, and the shared rule decides its share. The
        // reads share one snapshot (joining the caller's, when it has one), so
        // an edit moving an entry between the two cannot count it twice or
        // drop it.
        const { totals, crossing, fillType } = await this.transactionManager.runReadOnlySnapshot(async () => {
            const totals = await this.entryRepository.getBucketTotalsWithinRange(userId, startTimestamp, endTimestamp);
            const crossing = await this.entryRepository.getEntriesWithBucketCrossingRange(userId, startTimestamp, endTimestamp);
            const fillType = crossing.length > 0
                ? entryFillTypeOf(await this.settingsRepository.getSettingsByUserId(userId))
                : "end_time";
            return { totals, crossing, fillType };
        });

        if (crossing.length > 0) {
            const range = { start: startTimestamp, end: endTimestamp };
            const byBucket = new Map(totals.map((total) => [total.time_bucket_id, total]));
            const summedInSql = totals.length;
            for (const entry of crossing) {
                const seconds = ownedSeconds(entry, range, fillType);
                if (seconds <= 0 || entry.time_bucket_id == null) continue;
                const total = byBucket.get(entry.time_bucket_id);
                if (total != null) {
                    total.totalDuration += seconds;
                }
                else {
                    const added = {
                        time_bucket_id: entry.time_bucket_id,
                        name: entry.time_bucket_name,
                        code: entry.time_bucket_code,
                        color: entry.time_bucket_color,
                        totalDuration: seconds,
                    };
                    byBucket.set(entry.time_bucket_id, added);
                    totals.push(added);
                }
            }
            // The SQL orders by code; place a bucket only an edge entry
            // brought in the same way.
            if (totals.length > summedInSql) totals.sort((a, b) => compareCodes(a.code, b.code));
        }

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
        if (parsePositiveInt32(bucketId) == null) return null;
        const bucket = await this.bucketRepository.getBucketById(bucketId, userId);
        return bucket == null ? null : this.toServiceModel(bucket);
    }

    // What a bucket may be called, coded and colored is the server's business
    // rather than each client's: the values reach a stylesheet and a layout
    // unparsed, and the web, iOS and a hand-written API call all have to write
    // the same thing. `validateCatalogIdentity` is the whole rule.
    async createBucket(userId: number, name: unknown, code: unknown, color: unknown): Promise<WriteResult> {
        const { identity, error } = validateCatalogIdentity({ name, code, color });
        if (identity == null) return { success: false, error };

        const created = await this.bucketRepository.createBucket({
            name: identity.name,
            code: identity.code,
            color: identity.color,
            user_id: userId,
        });

        return created ? { success: true, error: null } : { success: false, error: "Bucket not created." };
    }

    // Passing the stored row turns on the unchanged-value carve-out: rows
    // written before these checks are not rewritten, so a client that reads one
    // and posts it back alongside a new name is renaming, not writing a bad
    // color, and refusing it would strand the record.
    async updateBucket(bucketId: number, userId: number, name: unknown, code: unknown, color: unknown): Promise<WriteResult> {
        if (parsePositiveInt32(bucketId) == null) {
            return { success: false, error: "Bucket not found or not authorized." };
        }
        const existingBucket = await this.bucketRepository.getBucketByIdUnscoped(bucketId);
        if (existingBucket == null || existingBucket.user_id !== userId)
            return { success: false, error: "Bucket not found or not authorized." };
        // Archived, perhaps on another device since this form opened: an edit
        // would change a bucket nobody can see, and make it vanish from the
        // form's list. The repository checks again as it writes.
        if (existingBucket.deleted) return { success: false, error: BUCKET_ARCHIVED_ERROR };

        const { identity, error } = validateCatalogIdentity(
            { name, code, color },
            { name: existingBucket.name, code: existingBucket.code, color: existingBucket.color },
        );
        if (identity == null) return { success: false, error };

        const updated = await this.bucketRepository.updateBucket(bucketId, {
            name: identity.name,
            code: identity.code,
            color: identity.color,
        });

        if (!updated) return { success: false, error: BUCKET_ARCHIVED_ERROR };

        this.pushService.bucketChanged(userId, bucketId);
        return { success: true, error: null };
    }

    async deleteBucket(bucketId: number, userId: number): Promise<boolean> {
        if (parsePositiveInt32(bucketId) == null) return false;
        return await this.dayCacheService.read(userId, async () => this.deleteBucketLocked(bucketId, userId));
    }

    private async deleteBucketLocked(bucketId: number, userId: number): Promise<boolean> {
        const existingBucket = await this.bucketRepository.getActiveBucketById(bucketId, userId);
        if (existingBucket == null) return false;

        return await this.bucketRepository.softDeleteBucket(bucketId, userId);
    }

    async restoreBucket(bucketId: number, userId: number): Promise<boolean> {
        if (parsePositiveInt32(bucketId) == null) return false;
        return await this.dayCacheService.read(userId, async () => this.restoreBucketLocked(bucketId, userId));
    }

    private async restoreBucketLocked(bucketId: number, userId: number): Promise<boolean> {
        const existingBucket = await this.bucketRepository.getBucketByIdUnscoped(bucketId);
        if (existingBucket == null || existingBucket.user_id !== userId || !existingBucket.deleted) return false;

        return await this.bucketRepository.restoreBucket(bucketId, userId);
    }

    async getDeleteImpact(bucketId: number, userId: number): Promise<BucketDeleteImpactView | null> {
        if (parsePositiveInt32(bucketId) == null) return null;
        return await this.transactionManager.runReadOnlySnapshot(async () => {
            const existingBucket = await this.bucketRepository.getBucketByIdUnscoped(bucketId);
            if (existingBucket == null || existingBucket.user_id !== userId || !existingBucket.deleted) return null;

            const [entryCount, currentFlow] = await Promise.all([
                this.entryRepository.countEntriesByBucketId(bucketId, userId),
                this.flowRepository.getCurrentFlow(userId),
            ]);

            return {
                EntryCount: entryCount,
                HasRunningTimer: currentFlow?.time_bucket_id === bucketId,
            };
        });
    }

    // Only soft-deleted buckets can be permanently deleted; everything that
    // references the bucket goes with it (entries and their tags, the running
    // flow if it uses the bucket, goal-bucket links). Cached day records may
    // include the deleted entries anywhere in history, so the user's day-record
    // cache is wiped wholesale and rebuilt lazily by getDayRecord.
    async permanentlyDeleteBucket(bucketId: number, userId: number): Promise<boolean> {
        if (parsePositiveInt32(bucketId) == null) return false;
        const outcome = await this.dayCacheService.mutate(userId, async () => this.permanentlyDeleteBucketLocked(bucketId, userId));
        if (outcome === null) return false;

        if (outcome.stoppedTimer) this.pushService.timerChanged(userId);
        return true;
    }

    private async permanentlyDeleteBucketLocked(bucketId: number, userId: number): Promise<{ stoppedTimer: boolean } | null> {
        const existingBucket = await this.bucketRepository.getBucketByIdUnscoped(bucketId);
        if (existingBucket == null || existingBucket.user_id !== userId || !existingBucket.deleted) return null;

        return await this.transactionManager.run(async () => {
            // A timer on this bucket is locked before its tags, the order
            // every timer write takes them in, so a tag change on it waits for
            // this delete (or this delete for it) instead of deadlocking, and
            // a tag it commits first is seen and deleted here. A timer on
            // another bucket is left unlocked; it can't move onto this one
            // meanwhile, since that write waits for the account's cache lock.
            const runningFlow = await this.flowRepository.getCurrentFlow(userId);
            const currentFlow = runningFlow?.time_bucket_id === bucketId
                ? await this.flowRepository.getCurrentFlowForUpdate(userId)
                : null;
            await this.tagRepository.deleteEntryTagsByBucketId(bucketId, userId);
            await this.entryRepository.deleteEntriesByBucketId(bucketId, userId);

            if (currentFlow != null && currentFlow.time_bucket_id === bucketId) {
                await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);
                await this.flowRepository.deleteCurrentFlow(userId);
            }

            await this.goalRepository.deleteGoalBucketsByBucketId(bucketId);
            await this.bucketRepository.deleteBucketById(bucketId, userId);
            return { stoppedTimer: currentFlow != null };
        });
    }
}

/** Ascending by code with nulls last, as PostgreSQL orders the column. */
function compareCodes(a: string | null, b: string | null): number {
    if (a === b) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    return a.localeCompare(b);
}
