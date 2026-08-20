import { DateTime } from "luxon";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IFlowService, FlowInput, SplitFlowInput, FlowTagInput, FlowTransitionOutcome } from "./interfaces/IFlowService";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { Flow } from "~~/shared/types/repository/Flow";
import type { FlowTag } from "~~/shared/types/repository/FlowTag";
import formatDuration from "../../formatDuration";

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

    /**
     * Runs one flow operation with every other one for the same user held off.
     *
     * The invariant "at most one running flow" used to be a read of
     * `getCurrentFlow` followed by a write, with nothing between them: twelve
     * simultaneous `POST /api/flow/new` calls all read "nothing running" and
     * all inserted, leaving five running flows for one account. Taking the
     * per-user advisory lock as the transaction's first statement makes the
     * read-decide-write sequence serial across every instance of the app, so a
     * transition always sees the state the previous one committed. Ownership
     * and validation reads go inside as well: checking a bucket outside the
     * lock only proves it was the user's a moment ago.
     */
    private async runExclusively<T>(userId: number, work: () => Promise<T>): Promise<T> {
        return await this.transactionManager.run(async () => {
            await this.flowRepository.lockUserFlows(userId);
            return await work();
        });
    }

    /**
     * Banks the elapsed part of a flow as a completed entry ending at
     * `endTime`, moving the flow's tags onto it.
     *
     * A span that is not positive is dropped rather than written. It is
     * reachable whenever a flow's start time is at or after the moment it is
     * being closed at — a flow started with a future `startTime`, or two
     * transitions landing in the same second — and every duration in the app is
     * a sum over `time_entries`, so a zero- or negative-length row silently
     * corrupts bucket totals and goal percentages. `EntryService.createEntry`
     * refuses the same bounds. The dropped span's tags go with it: there is no
     * entry left for them to describe.
     */
    private async bankFlowAsEntry(userId: number, flow: Flow, endTime: number, flowTags: FlowTag[]): Promise<void> {
        if (endTime <= flow.start_time) return;

        const newEntryId = await this.entryRepository.createEntry({
            user_id: userId,
            time_bucket_id: flow.time_bucket_id,
            description: flow.description,
            start_time: flow.start_time,
            end_time: endTime,
        });

        if (flowTags.length > 0) {
            await this.tagRepository.createEntryTags(newEntryId, flowTags.map((flowTag) => flowTag.tag_id));
        }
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

        const databaseTags = await this.tagRepository.getTagsByIds(tagIds, userId);
        return databaseTags.length === tagIds.length;
    }

    async newFlow(userId: number, input: FlowInput): Promise<FlowTransitionOutcome> {
        if (input.timeBucketId == null && input.code == null) return "rejected";

        return await this.runExclusively(userId, async () => {
            const resolvedBucketId = await this.resolveOwnedBucketId(userId, input.timeBucketId, input.code);
            if (resolvedBucketId == null) return "rejected";

            if (!(await this.ownsAllTags(userId, input.newTags))) return "rejected";

            // One reading of the clock for both the moment the old flow closes
            // and the moment the new one starts, so they cannot land a
            // millisecond apart and leave a gap or an overlap.
            const now = Math.floor(Date.now() / 1000);
            const currentFlow = await this.flowRepository.getCurrentFlow(userId);

            if (currentFlow != null) {
                const currentFlowTags = await this.tagRepository.getFlowTagsByFlowId(currentFlow.id);

                await this.bankFlowAsEntry(userId, currentFlow, now, currentFlowTags);
                await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);

                await this.flowRepository.updateFlow(currentFlow.id, {
                    description: input.description ?? "",
                    start_time: input.startTime ?? now,
                    time_bucket_id: resolvedBucketId,
                });

                if (input.newTags != null && input.newTags.length > 0) {
                    await this.tagRepository.createFlowTags(currentFlow.id, input.newTags);
                }

                return "success";
            }

            const newFlowId = await this.flowRepository.createFlow({
                user_id: userId,
                time_bucket_id: resolvedBucketId,
                description: input.description ?? "",
                start_time: input.startTime ?? now,
            });

            // Unreachable while the lock above is held — the read a line earlier
            // said there was no flow — but the unique index is what actually
            // guarantees it, so report the conflict instead of asserting.
            if (newFlowId == null) return "conflict";

            if (input.newTags != null && input.newTags.length > 0) {
                await this.tagRepository.createFlowTags(newFlowId, input.newTags);
            }

            return "success";
        });
    }

    async replaceFlow(userId: number, input: FlowInput): Promise<FlowTransitionOutcome> {
        if (input.timeBucketId == null && input.code == null) return "rejected";

        return await this.runExclusively(userId, async () => {
            const resolvedBucketId = await this.resolveOwnedBucketId(userId, input.timeBucketId, input.code);
            if (resolvedBucketId == null) return "rejected";

            if (!(await this.ownsAllTags(userId, input.newTags))) return "rejected";

            const updatedFlowId = await this.flowRepository.updateCurrentFlow(userId, {
                description: input.description ?? null,
                time_bucket_id: resolvedBucketId,
                ...(input.startTime != null ? { start_time: input.startTime } : {}),
            });

            // Nothing running is not an error here: replace has always been a
            // no-op success rather than a failure the caller has to handle.
            if (updatedFlowId == null) return "success";

            if (input.startTime == null) {
                if (input.newTags != null && input.newTags.length > 0) {
                    await this.tagRepository.deleteFlowTagsByFlowId(updatedFlowId);
                    await this.tagRepository.createFlowTags(updatedFlowId, input.newTags);
                }
            }
            else {
                if (input.newTags != null) {
                    await this.tagRepository.deleteFlowTagsByFlowId(updatedFlowId);
                    await this.tagRepository.createFlowTags(updatedFlowId, input.newTags);
                }
            }

            return "success";
        });
    }

    async splitFlow(userId: number, input: SplitFlowInput): Promise<FlowTransitionOutcome> {
        return await this.runExclusively(userId, async () => {
            let resolvedBucketId: number | null = null;

            if (input.timeBucketId != null) {
                const bucket = await this.bucketRepository.getBucketById(input.timeBucketId, userId);
                if (bucket == null) return "rejected";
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

            // Nothing to split is a no-op success, as it always has been.
            if (currentFlow == null) return "success";

            // A split point at or before the flow's start has no elapsed
            // portion to bank, and applying it would drag the flow's start time
            // backwards on top of writing a zero- or negative-length entry.
            // Moving a running flow's start is what `replaceFlow` is for.
            if (splitPoint <= currentFlow.start_time) return "rejected";

            const currentFlowTags = await this.tagRepository.getFlowTagsByFlowId(currentFlow.id);

            // Unlike `newFlow`, split *copies* the tags: the flow carries on
            // with them, so `bankFlowAsEntry` is followed by no delete.
            await this.bankFlowAsEntry(userId, currentFlow, splitPoint, currentFlowTags);

            await this.flowRepository.updateFlow(currentFlow.id, {
                description: input.description ?? null,
                start_time: splitPoint,
                time_bucket_id: resolvedBucketId ?? currentFlow.time_bucket_id,
            });

            return "success";
        });
    }

    async stopFlow(userId: number): Promise<FlowTransitionOutcome> {
        return await this.runExclusively(userId, async () => {
            const currentFlow = await this.flowRepository.getCurrentFlow(userId);

            // A second stop arriving behind the one that won finds nothing
            // running and says so, rather than stopping something it never saw.
            if (currentFlow == null) return "rejected";

            const currentFlowTags = await this.tagRepository.getFlowTagsByFlowId(currentFlow.id);

            await this.bankFlowAsEntry(userId, currentFlow, Math.floor(Date.now() / 1000), currentFlowTags);
            await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);
            await this.flowRepository.deleteCurrentFlow(userId);

            return "success";
        });
    }

    // The two tag operations below hold the same lock as the transitions. They
    // are not transitions themselves, but they read the running flow and then
    // write rows that reference it by id: a stop committing in between would
    // leave the insert pointing at a flow that no longer exists.

    async addTagToCurrentFlow(userId: number, input: FlowTagInput): Promise<boolean> {
        if (input.tagId == null && input.code == null) return false;

        return await this.runExclusively(userId, async () => {
            const tag = input.tagId != null
                ? await this.tagRepository.getTagById(input.tagId, userId)
                : await this.tagRepository.getTagByCode(userId, input.code!);

            if (tag == null) return false;

            const currentFlow = await this.flowRepository.getCurrentFlow(userId);
            if (currentFlow == null) return false;

            const existingFlowTags = await this.tagRepository.getFlowTagsByFlowId(currentFlow.id);
            if (existingFlowTags.some((flowTag) => flowTag.tag_id === tag.id)) return true;

            return await this.tagRepository.createFlowTags(currentFlow.id, [tag.id]);
        });
    }

    async clearCurrentFlowTags(userId: number): Promise<boolean> {
        return await this.runExclusively(userId, async () => {
            const currentFlow = await this.flowRepository.getCurrentFlow(userId);
            if (currentFlow == null) return false;

            return await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);
        });
    }
}
