import { DateTime } from "luxon";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IFlowService, FlowInput, SplitFlowInput, FlowTagInput } from "./interfaces/IFlowService";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import formatDuration from "../../formatDuration";
import { haveSameTagIds, normalizeTagIds } from "../../tagIds";

interface FlowServiceDependencies {
  flowRepository: IFlowRepository;
  bucketRepository: IBucketRepository;
  entryRepository: IEntryRepository;
  tagRepository: ITagRepository;
  transactionManager: ITransactionManager;
}

export class FlowService implements IFlowService {

    private flowRepository: IFlowRepository;
    private bucketRepository: IBucketRepository;
    private entryRepository: IEntryRepository;
    private tagRepository: ITagRepository;
    private transactionManager: ITransactionManager;

    constructor({ flowRepository, bucketRepository, entryRepository, tagRepository, transactionManager }: FlowServiceDependencies) {
        this.flowRepository = flowRepository;
        this.bucketRepository = bucketRepository;
        this.entryRepository = entryRepository;
        this.tagRepository = tagRepository;
        this.transactionManager = transactionManager;
    }

    async getCurrentFlow(userId: number): Promise<CurrentFlowView> {
        const current = await this.flowRepository.getCurrentFlowWithBucket(userId);

        if (current == null) {
            return {
                Id: null,
                StartTime: null,
                Duration: null,
                Description: null,
                TimeBucketId: null,
                TimeBucketName: null,
                TimeBucketCode: null,
                TimeBucketColor: null,
                Code: null,
                TextVersion: null,
                IsRunning: false,
                Tags: [],
            };
        }

        const flowTags = await this.tagRepository.getFlowTagsByFlowId(current.flow.id);
        const duration = DateTime.now().toSeconds() - current.flow.start_time;

        return {
            Id: current.flow.id,
            StartTime: current.flow.start_time,
            Duration: duration,
            Description: current.flow.description,
            TimeBucketId: current.bucket?.id ?? null,
            TimeBucketName: current.bucket?.name ?? null,
            TimeBucketCode: current.bucket?.code ?? null,
            TimeBucketColor: current.bucket?.color ?? null,
            Code: current.bucket?.code ?? null,
            TextVersion: current.bucket?.name + ": " + formatDuration(duration),
            IsRunning: true,
            Tags: flowTags.map((flowTag) => flowTag.tag_id),
        };
    }

    /** Resolves an input bucket id or code to a bucket owned by the user, or null if neither resolves. */
    private async resolveOwnedBucketId(userId: number, timeBucketId: number | undefined | null, code: string | undefined | null): Promise<number | null> {
        const bucket = timeBucketId != null
            ? await this.bucketRepository.getBucketById(timeBucketId, userId)
            : code != null
                ? await this.bucketRepository.getBucketByCode(userId, code)
                : null;

        return bucket?.id ?? null;
    }

    /** Returns false when any of the requested tag ids does not belong to the user. */
    private async ownsAllTags(userId: number, tagIds: number[] | undefined | null): Promise<boolean> {
        if (tagIds == null || tagIds.length === 0) return true;

        const normalizedTagIds = normalizeTagIds(tagIds);
        const databaseTags = await this.tagRepository.getTagsByIds(normalizedTagIds, userId);
        return databaseTags.length === normalizedTagIds.length;
    }

    async newFlow(userId: number, input: FlowInput): Promise<boolean> {
        if (input.timeBucketId == null && input.code == null) return false;

        const resolvedBucketId = await this.resolveOwnedBucketId(userId, input.timeBucketId, input.code);
        if (resolvedBucketId == null) return false;

        const newTagIds = input.newTags == null ? null : normalizeTagIds(input.newTags);
        if (!(await this.ownsAllTags(userId, newTagIds))) return false;

        const currentFlow = await this.flowRepository.getCurrentFlow(userId);

        if (currentFlow != null) {
            const currentFlowTags = await this.tagRepository.getFlowTagsByFlowId(currentFlow.id);

            await this.transactionManager.run(async () => {
                const newEntryId = await this.entryRepository.createEntry({
                    user_id: userId,
                    time_bucket_id: currentFlow.time_bucket_id,
                    description: currentFlow.description,
                    start_time: currentFlow.start_time,
                    end_time: Math.floor(Date.now() / 1000),
                });

                await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);

                if (currentFlowTags.length > 0) {
                    await this.tagRepository.createEntryTags(newEntryId, currentFlowTags.map((flowTag) => flowTag.tag_id));
                }

                await this.flowRepository.updateFlow(currentFlow.id, {
                    description: input.description ?? "",
                    start_time: input.startTime ?? Math.floor(Date.now() / 1000),
                    time_bucket_id: resolvedBucketId,
                });

                if (newTagIds != null && newTagIds.length > 0) {
                    await this.tagRepository.createFlowTags(currentFlow.id, newTagIds);
                }
            });

            return true;
        }

        await this.transactionManager.run(async () => {
            const newFlowId = await this.flowRepository.createFlow({
                user_id: userId,
                time_bucket_id: resolvedBucketId,
                description: input.description ?? "",
                start_time: input.startTime ?? Math.floor(Date.now() / 1000),
            });

            if (newTagIds != null && newTagIds.length > 0) {
                await this.tagRepository.createFlowTags(newFlowId, newTagIds);
            }
        });

        return true;
    }

    async replaceFlow(userId: number, input: FlowInput): Promise<boolean> {
        if (input.timeBucketId == null && input.code == null) return false;

        const resolvedBucketId = await this.resolveOwnedBucketId(userId, input.timeBucketId, input.code);
        if (resolvedBucketId == null) return false;

        const replacementTagIds = input.newTags == null ? null : normalizeTagIds(input.newTags);
        if (!(await this.ownsAllTags(userId, replacementTagIds))) return false;

        return await this.transactionManager.run(async () => {
            const updatedFlowId = await this.flowRepository.updateCurrentFlow(userId, {
                description: input.description ?? null,
                time_bucket_id: resolvedBucketId,
                ...(input.startTime != null ? { start_time: input.startTime } : {}),
            });

            if (updatedFlowId == null) return true;

            if (replacementTagIds != null) {
                const currentFlowTags = await this.tagRepository.getFlowTagsByFlowId(updatedFlowId);
                const currentTagIds = currentFlowTags.map((flowTag) => flowTag.tag_id);
                const hasDuplicateCurrentTags = normalizeTagIds(currentTagIds).length !== currentTagIds.length;

                if (hasDuplicateCurrentTags || !haveSameTagIds(currentTagIds, replacementTagIds)) {
                    await this.tagRepository.deleteFlowTagsByFlowId(updatedFlowId);

                    if (replacementTagIds.length > 0) {
                        await this.tagRepository.createFlowTags(updatedFlowId, replacementTagIds);
                    }
                }
            }

            return true;
        });
    }

    async splitFlow(userId: number, input: SplitFlowInput): Promise<boolean> {
        let resolvedBucketId: number | null = null;

        if (input.timeBucketId != null) {
            const bucket = await this.bucketRepository.getBucketById(input.timeBucketId, userId);
            if (bucket == null) return false;
            resolvedBucketId = bucket.id;
        }
        else if (input.code != null) {
            // An unknown code intentionally falls back to the current flow's bucket.
            const bucket = await this.bucketRepository.getBucketByCode(userId, input.code);
            if (bucket != null) {
                resolvedBucketId = bucket.id;
            }
        }

        const splitPoint = input.splitTimestamp ?? Math.floor(Date.now() / 1000) - (input.splitTimeAgo ?? 0);

        const currentFlow = await this.flowRepository.getCurrentFlow(userId);

        if (currentFlow != null) {
            const currentFlowTags = await this.tagRepository.getFlowTagsByFlowId(currentFlow.id);

            await this.transactionManager.run(async () => {
                const newEntryId = await this.entryRepository.createEntry({
                    user_id: userId,
                    time_bucket_id: currentFlow.time_bucket_id,
                    description: currentFlow.description,
                    start_time: currentFlow.start_time,
                    end_time: splitPoint,
                });

                if (currentFlowTags.length > 0) {
                    await this.tagRepository.createEntryTags(newEntryId, currentFlowTags.map((flowTag) => flowTag.tag_id));
                }

                await this.flowRepository.updateFlow(currentFlow.id, {
                    description: input.description ?? null,
                    start_time: splitPoint,
                    time_bucket_id: resolvedBucketId ?? currentFlow.time_bucket_id,
                });
            });
        }

        return true;
    }

    async stopFlow(userId: number): Promise<boolean> {
        const currentFlow = await this.flowRepository.getCurrentFlow(userId);

        if (currentFlow == null) return false;

        const currentFlowTags = await this.tagRepository.getFlowTagsByFlowId(currentFlow.id);

        await this.transactionManager.run(async () => {
            const newEntryId = await this.entryRepository.createEntry({
                user_id: userId,
                time_bucket_id: currentFlow.time_bucket_id,
                description: currentFlow.description,
                start_time: currentFlow.start_time,
                end_time: Math.floor(Date.now() / 1000),
            });

            if (currentFlowTags.length > 0) {
                await this.tagRepository.createEntryTags(newEntryId, currentFlowTags.map((flowTag) => flowTag.tag_id));
            }

            await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);
            await this.flowRepository.deleteCurrentFlow(userId);
        });

        return true;
    }

    async addTagToCurrentFlow(userId: number, input: FlowTagInput): Promise<boolean> {
        if (input.tagId == null && input.code == null) return false;

        const tag = input.tagId != null
            ? await this.tagRepository.getTagById(input.tagId, userId)
            : await this.tagRepository.getTagByCode(userId, input.code!);

        if (tag == null) return false;

        const currentFlow = await this.flowRepository.getCurrentFlow(userId);
        if (currentFlow == null) return false;

        const existingFlowTags = await this.tagRepository.getFlowTagsByFlowId(currentFlow.id);
        if (existingFlowTags.some((flowTag) => flowTag.tag_id === tag.id)) return true;

        return await this.tagRepository.createFlowTags(currentFlow.id, [tag.id]);
    }

    async clearCurrentFlowTags(userId: number): Promise<boolean> {
        const currentFlow = await this.flowRepository.getCurrentFlow(userId);
        if (currentFlow == null) return false;

        return await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);
    }
}
