import type { CacheInterval } from "./affectedCacheDates";
import type { DayCacheService } from "./DayCacheService";
import { DateTime } from "luxon";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { Flow } from "~~/shared/types/repository/Flow";
import type { IFlowService, FlowInput, SplitFlowInput, FlowTagInput, ExpectedFlow, ReplaceFlowInput, StopFlowInput } from "./interfaces/IFlowService";
import { FlowAlreadyRunningError, type IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { IPushService, TimerChangeOrigin } from "./interfaces/IPushService";
import formatDuration from "../../formatDuration";
import { sameIdSet } from "~~/shared/utils/sameIdSet";
import { isFlowStartAllowed } from "~~/shared/utils/entryBounds";
import {
    MAX_TAGS_PER_ENTRY,
    parseBoundedString,
    parseOptionalBoundedString,
    parsePositiveInt32,
    parsePositiveInt32Array,
    parseSafeInteger,
} from "~~/shared/utils/inputValidation";

interface FlowServiceDependencies {
  dayCacheService: DayCacheService;
  flowRepository: IFlowRepository;
  bucketRepository: IBucketRepository;
  entryRepository: IEntryRepository;
  tagRepository: ITagRepository;
  pushService: IPushService;
  transactionManager: ITransactionManager;
}

export class FlowService implements IFlowService {

    private flowRepository: IFlowRepository;
    private bucketRepository: IBucketRepository;
    private entryRepository: IEntryRepository;
    private tagRepository: ITagRepository;
    private pushService: IPushService;
    private transactionManager: ITransactionManager;

    private dayCacheService: DayCacheService;

    constructor({ dayCacheService, flowRepository, bucketRepository, entryRepository, tagRepository, pushService, transactionManager }: FlowServiceDependencies) {
        this.dayCacheService = dayCacheService;
        this.flowRepository = flowRepository;
        this.bucketRepository = bucketRepository;
        this.entryRepository = entryRepository;
        this.tagRepository = tagRepository;
        this.pushService = pushService;
        this.transactionManager = transactionManager;
    }

    private async cacheIntervals(userId: number, input?: { startTime?: number | null; splitTimestamp?: number | null }): Promise<CacheInterval[]> {
        const flow = await this.flowRepository.getCurrentFlowForUpdate(userId);
        const now = this.nowSeconds();
        // A requested time counts only when a timer may hold it: the scope is
        // worked out before the checks that refuse the rest, and an unchecked
        // time could be decades away or past what a date can hold.
        const requested = [input?.startTime, input?.splitTimestamp]
            .filter((time): time is number => typeof time === "number" && time <= now && isFlowStartAllowed(time, now));
        const times = [flow?.start_time, ...requested, now]
            .filter((time): time is number => time != null && Number.isFinite(time));
        return [{ start: Math.min(...times), end: Math.max(...times) }];
    }

    async getCurrentFlow(userId: number): Promise<CurrentFlowView> {
        const { current, flowTags } = await this.transactionManager.runReadOnlySnapshot(async () => {
            const current = await this.flowRepository.getCurrentFlowWithBucket(userId);
            const flowTags = current == null ? [] : await this.tagRepository.getFlowTagsByFlowId(current.flow.id);
            return { current, flowTags };
        });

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

    /** Prefer an active match when a code has been reused. */
    private async resolveOwnedBucket(userId: number, timeBucketId: number | undefined | null, code: string | undefined | null) {
        if (timeBucketId != null) return await this.bucketRepository.getBucketById(timeBucketId, userId);
        if (code == null) return null;
        return await this.bucketRepository.getActiveBucketByCode(userId, code)
            ?? await this.bucketRepository.getBucketByCode(userId, code);
    }

    /** Returns false when any of the requested tag ids does not belong to the user. */
    private async ownsAllTags(userId: number, tagIds: number[] | undefined | null): Promise<boolean> {
        if (tagIds == null || tagIds.length === 0) return true;

        const databaseTags = await this.tagRepository.getTagsByIds(tagIds, userId);
        return databaseTags.length === tagIds.length;
    }

    /**
     * Whether `expectedStartTime` (see `ExpectedFlow`) is absent, null or a
     * timestamp. Request bodies are untrusted even though the input is typed.
     */
    private isExpectationValid(input: ExpectedFlow): boolean {
        const expected: unknown = input.expectedStartTime;
        return expected === undefined || expected === null || Number.isSafeInteger(expected);
    }

    /** Whether the running flow, read under the lock, is the one the caller expects. */
    private meetsExpectation(input: ExpectedFlow, currentFlow: Flow | null): boolean {
        return input.expectedStartTime === undefined || (currentFlow?.start_time ?? null) === input.expectedStartTime;
    }

    /** Whole seconds since the epoch — the unit every flow and entry timestamp uses. */
    private nowSeconds(): number {
        return Math.floor(Date.now() / 1000);
    }

    /**
     * Banks the elapsed part of `flow` as a finished entry ending at `endTime`,
     * carrying the flow's tags onto it. Shared by every transition that closes
     * a running flow: start-a-new-one, split and stop.
     *
     * A flow whose start is not before `endTime` has no elapsed time to bank,
     * so nothing is written: a transition must never mint an entry that runs
     * backwards or occupies no time. Every duration downstream — bucket totals,
     * goal percentages, the day-record cache — is `end_time - start_time`, so
     * one such row poisons all of them, and `time_entries_start_before_end`
     * would refuse it anyway. Return the banked tag IDs so a split can carry
     * them over to its successor when no new tag set was supplied.
     */
    private async bankFlowAsEntry(userId: number, flow: Flow, endTime: number): Promise<number[]> {
        if (endTime <= flow.start_time) return [];

        const flowTags = await this.tagRepository.getFlowTagsByFlowId(flow.id);
        const tagIds = [...new Set(flowTags.map((flowTag) => flowTag.tag_id))];

        const newEntryId = await this.entryRepository.createEntry({
            user_id: userId,
            time_bucket_id: flow.time_bucket_id,
            description: flow.description,
            start_time: flow.start_time,
            end_time: endTime,
        });

        if (tagIds.length > 0) {
            await this.tagRepository.createEntryTags(newEntryId, tagIds);
        }
        return tagIds;
    }

    private async restartFlow(flowId: number, fields: Pick<Flow, "description" | "start_time" | "time_bucket_id">, tags: number[]): Promise<void> {
        await this.tagRepository.deleteFlowTagsByFlowId(flowId);
        const nextFlowId = await this.flowRepository.restartFlow(flowId, fields);
        if (tags.length > 0) await this.tagRepository.createFlowTags(nextFlowId, tags);
    }

    // Malformed requests are refused before any database call, the cache
    // lock included.
    async newFlow(userId: number, input: FlowInput & ExpectedFlow, origin?: TimerChangeOrigin): Promise<boolean> {
        if (input.timeBucketId == null && input.code == null) return false;
        if (input.timeBucketId != null && parsePositiveInt32(input.timeBucketId) == null) return false;
        if (input.code != null && parseBoundedString(input.code, { minLength: 1 }) == null) return false;
        if (input.startTime != null && parseSafeInteger(input.startTime) == null) return false;
        const description = parseOptionalBoundedString(input.description);
        if (!description.ok) return false;
        const newTags = input.newTags == null ? undefined : parsePositiveInt32Array(input.newTags);
        if (input.newTags != null && newTags == null) return false;
        if (!this.isExpectationValid(input)) return false;

        const normalizedInput: FlowInput & ExpectedFlow = {
            ...input,
            description: description.value ?? undefined,
            newTags: newTags ?? undefined,
        };
        try {
            const started = await this.dayCacheService.mutate(userId, async () => this.newFlowLocked(userId, normalizedInput), async () => this.cacheIntervals(userId, normalizedInput));
            // Past the cache lock's transaction, so the change has committed.
            if (started) this.pushService.timerChanged(userId, { ...origin, started: true });
            return started;
        } catch (error) {
            // Nothing exists to lock when no flow is running, so two starts can
            // still both reach the insert; the unique constraint refuses the
            // second. Caught past the cache lock's transaction, which it
            // rolls back whole, so the account keeps the one flow that won and
            // this caller is told it did not start one.
            if (error instanceof FlowAlreadyRunningError) return false;

            throw error;
        }
    }

    private async newFlowLocked(userId: number, input: FlowInput & ExpectedFlow): Promise<boolean> {
        // A flow that has not started yet cannot be running, and its start would
        // sit ahead of the moment it is later banked at — the negative-duration
        // entry this guard exists to prevent.
        if (input.startTime != null && input.startTime > this.nowSeconds()) return false;

        // Nor be backdated further than an entry may last (`shared/utils/
        // entryBounds`): stopping it banks that whole span as one entry.
        if (input.startTime != null && !isFlowStartAllowed(input.startTime, this.nowSeconds())) return false;

        const bucket = input.timeBucketId != null
            ? await this.bucketRepository.getActiveBucketById(input.timeBucketId, userId)
            : await this.bucketRepository.getActiveBucketByCode(userId, input.code!);
        if (bucket == null) return false;

        if (!(await this.ownsAllTags(userId, input.newTags))) return false;

        return await this.transactionManager.run(async () => {
            // Read the flow under the lock: deciding whether to bank the
            // running one or start a fresh one outside the transaction is
            // what let two simultaneous starts both act on what they read.
            const currentFlow = await this.flowRepository.getCurrentFlowForUpdate(userId);

            // A caller that expects nothing running would otherwise bank
            // and replace a timer it never saw (started on another device).
            if (!this.meetsExpectation(input, currentFlow)) return false;

            const cutover = input.startTime ?? this.nowSeconds();
            const fields = {
                description: input.description ?? "",
                start_time: cutover,
                time_bucket_id: bucket.id,
            };

            if (currentFlow != null) {
                if (input.startTime != null && cutover <= currentFlow.start_time) return false;
                await this.bankFlowAsEntry(userId, currentFlow, cutover);
                await this.restartFlow(currentFlow.id, fields, input.newTags ?? []);
                return true;
            }

            const newFlowId = await this.flowRepository.createFlow({ user_id: userId, ...fields });

            if (input.newTags != null && input.newTags.length > 0) {
                await this.tagRepository.createFlowTags(newFlowId, input.newTags);
            }

            return true;
        });
    }

    async replaceFlow(userId: number, input: ReplaceFlowInput, origin?: TimerChangeOrigin): Promise<boolean> {
        if (input.timeBucketId == null && input.code == null) return false;
        if (input.timeBucketId != null && parsePositiveInt32(input.timeBucketId) == null) return false;
        if (input.code != null && parseBoundedString(input.code, { minLength: 1 }) == null) return false;
        if (input.startTime != null && parseSafeInteger(input.startTime) == null) return false;
        const description = parseOptionalBoundedString(input.description);
        if (!description.ok) return false;
        const newTags = input.newTags == null ? undefined : parsePositiveInt32Array(input.newTags, Number.MAX_SAFE_INTEGER);
        if (input.newTags != null && newTags == null) return false;
        const expected = input.expectedFlowId;
        if (expected !== undefined && parsePositiveInt32(expected) == null) return false;

        const normalizedInput: ReplaceFlowInput = {
            ...input,
            description: description.value ?? undefined,
            newTags: newTags ?? undefined,
        };
        const replaced = await this.dayCacheService.mutate(userId, async () => this.replaceFlowLocked(userId, normalizedInput), async () => this.cacheIntervals(userId, normalizedInput));
        if (replaced) this.pushService.timerChanged(userId, origin);
        return replaced;
    }

    private async replaceFlowLocked(userId: number, input: ReplaceFlowInput): Promise<boolean> {
        // Same rules as `newFlow`: a running flow cannot start in the future,
        // nor further back than an entry may last.
        if (input.startTime != null && input.startTime > this.nowSeconds()) return false;

        // The adjust form resends the start it loaded with every edit, so a
        // timer running longer than the cap would refuse even a description
        // change. A start equal to the stored one is no change, so it is left
        // out of the write rather than refused; only a new start is bounded.
        // Whether it equals the stored one is decided inside the transaction,
        // under the flow's row lock (below).
        const startNeedsMatch = input.startTime != null && !isFlowStartAllowed(input.startTime, this.nowSeconds());

        const bucket = await this.resolveOwnedBucket(userId, input.timeBucketId, input.code);
        if (bucket == null) return false;

        // A provided list replaces the whole tag set; an omitted field leaves it
        // alone. Normalize to a distinct set first: a repeated id would fail the
        // ownership count and, unchecked, write duplicate flow-tag rows. When a
        // legacy flow already holds more than MAX_TAGS_PER_ENTRY tags,
        // resubmitting that exact tag set unchanged is allowed under the row
        // lock below without running an oversized `IN (...)` query.
        const newTags = input.newTags != null ? [...new Set(input.newTags)] : null;
        const tagsNeedMatch = newTags != null && newTags.length > MAX_TAGS_PER_ENTRY;

        if (!tagsNeedMatch && !(await this.ownsAllTags(userId, newTags))) return false;

        return await this.transactionManager.run(async () => {
            // The update alone claims the timer unless we need to compare the
            // bucket, start, or an oversized tag set with the running segment first.
            let startTime = input.startTime;
            let tagsToWrite = newTags;
            if (startNeedsMatch || bucket.deleted || tagsNeedMatch) {
                const currentFlow = await this.flowRepository.getCurrentFlowForUpdate(userId);
                if (currentFlow == null) return false;
                if (bucket.deleted && currentFlow.time_bucket_id !== bucket.id) return false;
                if (startNeedsMatch) {
                    if (currentFlow.start_time !== startTime) return false;
                    startTime = undefined;
                }
                if (tagsNeedMatch) {
                    const existingIds = (await this.tagRepository.getFlowTagsByFlowId(currentFlow.id))
                        .map((flowTag) => flowTag.tag_id);
                    if (!sameIdSet(existingIds, newTags!)) return false;
                    tagsToWrite = null;
                }
            }

            const updatedFlowId = await this.flowRepository.updateCurrentFlow(userId, {
                description: input.description ?? null,
                time_bucket_id: bucket.id,
                ...(startTime != null ? { start_time: startTime } : {}),
            }, input.expectedFlowId);

            if (updatedFlowId == null) return false;

            // `newTags` is the whole new set, as the API docs promise: an empty
            // list clears the tags, and omitting the field leaves them alone.
            // When the set is unchanged (a reorder, or the same tags resubmitted)
            // the rows are left untouched rather than deleted and rewritten.
            if (tagsToWrite != null) {
                const existingIds = (await this.tagRepository.getFlowTagsByFlowId(updatedFlowId))
                    .map((flowTag) => flowTag.tag_id);

                // Skip the rewrite only when the stored rows are already exactly
                // this set — the row count guards the id comparison. A flow that
                // holds duplicate rows (written before `addTagToCurrentFlow`
                // locked the timer, since `flow_tags` has no unique
                // `(flow_id, tag_id)` constraint) has more rows than the
                // distinct `newTags`, so it is rewritten and repaired here.
                const alreadyStored = existingIds.length === tagsToWrite.length && sameIdSet(existingIds, tagsToWrite);

                if (!alreadyStored) {
                    await this.tagRepository.deleteFlowTagsByFlowId(updatedFlowId);

                    if (tagsToWrite.length > 0) {
                        await this.tagRepository.createFlowTags(updatedFlowId, tagsToWrite);
                    }
                }
            }

            return true;
        });
    }

    async splitFlow(userId: number, input: SplitFlowInput, origin?: TimerChangeOrigin): Promise<boolean> {
        if (!this.isExpectationValid(input)) return false;
        // Request bodies are untrusted even though the service interface is typed.
        if (input.timeBucketId != null && parsePositiveInt32(input.timeBucketId) == null) return false;
        if (input.code != null && parseBoundedString(input.code) == null) return false;
        const description = parseOptionalBoundedString(input.description);
        if (!description.ok) return false;
        const newTags = input.newTags == null ? undefined : parsePositiveInt32Array(input.newTags);
        if (input.newTags != null && newTags == null) return false;
        if (input.splitTimestamp != null && input.splitTimeAgo != null) return false;
        if (input.splitTimestamp != null && parseSafeInteger(input.splitTimestamp) == null) return false;
        if (input.splitTimeAgo != null) {
            const ago = parseSafeInteger(input.splitTimeAgo);
            if (ago == null || ago < 0) return false;
        }

        const normalizedInput: SplitFlowInput = {
            ...input,
            description: description.value ?? undefined,
            newTags: newTags ?? undefined,
        };
        const split = await this.dayCacheService.mutate(userId, async () => this.splitFlowLocked(userId, normalizedInput), async () => this.cacheIntervals(userId, normalizedInput));
        if (split) this.pushService.timerChanged(userId, origin);
        return split;
    }

    private async splitFlowLocked(userId: number, input: SplitFlowInput): Promise<boolean> {
        const newTags = input.newTags != null ? [...new Set(input.newTags)] : null;
        if (!(await this.ownsAllTags(userId, newTags))) return false;
        const bucket = await this.resolveOwnedBucket(userId, input.timeBucketId, input.code);
        // An unknown code intentionally falls back to the current flow's bucket.
        if (input.timeBucketId != null && bucket == null) return false;

        const splitPoint = input.splitTimestamp ?? this.nowSeconds() - (input.splitTimeAgo ?? 0);

        // A split in the future would restart the flow at a start time that has
        // not happened yet; the next transition then banks it backwards.
        if (splitPoint > this.nowSeconds()) return false;

        return await this.transactionManager.run(async () => {
            // Under the lock, so two splits arriving together cannot both bank
            // the stretch up to the split point.
            const currentFlow = await this.flowRepository.getCurrentFlowForUpdate(userId);

            if (currentFlow == null) return false;
            if (!this.meetsExpectation(input, currentFlow)) return false;
            if (bucket?.deleted && bucket.id !== currentFlow.time_bucket_id) return false;

            // The split point has to fall strictly inside the running flow, for
            // the reason `EntryService.splitEntry` requires the same: on or
            // before the start, the banked half runs backwards or occupies no
            // time at all.
            if (splitPoint <= currentFlow.start_time) return false;

            const bankedTags = await this.bankFlowAsEntry(userId, currentFlow, splitPoint);

            await this.restartFlow(currentFlow.id, {
                description: input.description ?? null,
                start_time: splitPoint,
                time_bucket_id: bucket?.id ?? currentFlow.time_bucket_id,
            }, newTags ?? bankedTags);

            return true;
        });
    }

    async stopFlow(userId: number, input: StopFlowInput = {}, origin?: TimerChangeOrigin): Promise<boolean> {
        if (!this.isExpectationValid(input)) return false;
        const endTime: unknown = input.endTime;
        if (endTime != null && (!Number.isSafeInteger(endTime) || (endTime as number) > this.nowSeconds())) return false;
        const stopped = await this.dayCacheService.mutate(userId, async () => this.stopFlowLocked(userId, input), async () => this.cacheIntervals(userId));
        if (stopped) this.pushService.timerChanged(userId, origin);
        return stopped;
    }

    private async stopFlowLocked(userId: number, input: StopFlowInput): Promise<boolean> {
        return await this.transactionManager.run(async () => {
            // Whoever locks the flow first banks it and deletes it; the other
            // caller's read then finds nothing and is told so, rather than
            // writing a second entry for the same stretch of time.
            const currentFlow = await this.flowRepository.getCurrentFlowForUpdate(userId);

            if (currentFlow == null) return false;
            if (!this.meetsExpectation(input, currentFlow)) return false;

            // A chosen end has to fall inside the timer, for the reason a split
            // point does: on or before the start there is nothing to bank, and
            // the time the caller meant to keep would be lost with the timer.
            const endTime = input.endTime ?? this.nowSeconds();
            if (input.endTime != null && endTime <= currentFlow.start_time) return false;

            await this.bankFlowAsEntry(userId, currentFlow, endTime);

            await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);
            await this.flowRepository.deleteCurrentFlow(userId);

            return true;
        });
    }

    async addTagToCurrentFlow(userId: number, input: FlowTagInput): Promise<boolean> {
        if (input.tagId == null && input.code == null) return false;
        if (input.tagId != null && parsePositiveInt32(input.tagId) == null) return false;
        if (input.code != null && parseBoundedString(input.code, { minLength: 1 }) == null) return false;

        // Locks the timer the way a stop or a switch does. Two additions of
        // one tag then can't both pass the existence check, and an addition
        // can't write to a timer that a stop has just banked and deleted.
        // Tags don't change scores, so this doesn't take the cache lock. Nor
        // does any device draw them, so it pushes nothing.
        return await this.transactionManager.run(async () => {
            const currentFlow = await this.flowRepository.getCurrentFlowForUpdate(userId);
            if (currentFlow == null) return false;

            // A tag deletion takes this same timer lock before removing links.
            // Resolve after waiting so a deletion that won returns a refusal.
            const tag = input.tagId != null
                ? await this.tagRepository.getTagById(input.tagId, userId)
                : await this.tagRepository.getTagByCode(userId, input.code!);

            if (tag == null) return false;

            const existingFlowTags = await this.tagRepository.getFlowTagsByFlowId(currentFlow.id);
            if (existingFlowTags.some((flowTag) => flowTag.tag_id === tag.id)) return true;

            return await this.tagRepository.createFlowTags(currentFlow.id, [tag.id]);
        });
    }

    async clearCurrentFlowTags(userId: number): Promise<boolean> {
        return await this.transactionManager.run(async () => {
            const currentFlow = await this.flowRepository.getCurrentFlowForUpdate(userId);
            if (currentFlow == null) return false;

            return await this.tagRepository.deleteFlowTagsByFlowId(currentFlow.id);
        });
    }
}
