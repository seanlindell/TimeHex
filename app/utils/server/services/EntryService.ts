import { scheduler } from "node:timers/promises";
import type { DayCacheService } from "./DayCacheService";
import type { TimezoneTimeline } from "./timezoneTimeline";
import { DateTime } from "luxon";
import type { Entry } from "~~/shared/types/service/Entry";
import type { Entry as EntryRow } from "~~/shared/types/repository/Entry";
import type { EditEntryView } from "~~/shared/types/view/EditEntryView";
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { QueryResultView } from "~~/shared/types/view/QueryResultView";
import type { HourlyHeatmapView, HourlyHeatmapBucket } from "~~/shared/types/view/HourlyHeatmapView";
import type { IEntryRepository, EntryWithBucket } from "../repositories/interfaces/IEntryRepository";
import type { IEntryService, SummaryEntriesInput, EntrySearchInput, CreateEntryInput, EditEntryInput, EditEntryExpectation, EditEntryResult, SplitEntryInput } from "./interfaces/IEntryService";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { EntryTagView } from "~~/shared/types/view/EntryTagView";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import formatDuration from "../../formatDuration";
import { editableDuration, entryIntervalProblem, quickEntryIntervalProblem } from "~~/shared/utils/entryBounds";
import { entryFillTypeOf, ownedParts } from "./entryOwnership";
import { sameIdSet } from "~~/shared/utils/sameIdSet";
import isIsoDate from "~~/shared/utils/isIsoDate";
import {
    MAX_TAGS_PER_ENTRY,
    parseOptionalBoundedString,
    parsePositiveInt32,
    parsePositiveInt32Array,
    parseSafeInteger,
    parseSafeIntegerParam,
} from "~~/shared/utils/inputValidation";

interface EntryServiceDependencies {
  dayCacheService: DayCacheService;
  entryRepository: IEntryRepository;
  tagRepository: ITagRepository;
  bucketRepository: IBucketRepository;
  settingsRepository: ISettingsRepository;
  timezoneService: ITimezoneService;

  transactionManager: ITransactionManager;
}

export class EntryService implements IEntryService {

    private entryRepository: IEntryRepository;
    private tagRepository: ITagRepository;
    private bucketRepository: IBucketRepository;
    private settingsRepository: ISettingsRepository;
    private timezoneService: ITimezoneService;

    private transactionManager: ITransactionManager;

    private dayCacheService: DayCacheService;

    constructor({ dayCacheService, entryRepository, tagRepository, bucketRepository, settingsRepository, timezoneService, transactionManager }: EntryServiceDependencies) {
        this.dayCacheService = dayCacheService;
        this.entryRepository = entryRepository;
        this.tagRepository = tagRepository;
        this.bucketRepository = bucketRepository;
        this.settingsRepository = settingsRepository;
        this.timezoneService = timezoneService;
        this.transactionManager = transactionManager;
    }

    /**
     * `owned` is the part of the entry the requested range counts
     * (`entryOwnership.ownedPart`); the stored times are kept as they are, so
     * a client that edits from a list never writes a clipped interval back.
     */
    private toEntryView(entry: EntryWithBucket, tags: EntryTagView[] = [], owned: { start_time: number; end_time: number } = entry, timeline?: TimezoneTimeline): EntryView {
        const view: EntryView = {
            Id: entry.id,
            StartTime: entry.start_time,
            EndTime: entry.end_time,
            OwnedStartTime: owned.start_time,
            OwnedEndTime: owned.end_time,
            Description: entry.description,
            TimeBucketId: entry.time_bucket_id,
            TimeBucketName: entry.time_bucket_name,
            TimeBucketCode: entry.time_bucket_code,
            TimeBucketColor: entry.time_bucket_color,
            Tags: tags,
        };
        // Today and dated lists use the same historical clock. An end
        // exactly at a move closes the interval in the old zone.
        if (timeline) {
            view.OwnedStartZone = timeline.zoneAt(owned.start_time);
            view.OwnedEndZone = timeline.zoneAt(owned.end_time - 1);
        }
        return view;
    }

    /** Fetches the tags for a set of entries and groups them by entry id for display. */
    private async getTagsByEntryId(entryIds: number[]): Promise<Map<number, EntryTagView[]>> {
        const tagDetails = await this.tagRepository.getTagDetailsForEntryIds(entryIds);

        const tagsByEntryId = new Map<number, EntryTagView[]>();
        for (const tag of tagDetails) {
            const view: EntryTagView = { Id: tag.tag_id, Name: tag.name, Code: tag.code, Color: tag.color };
            const existing = tagsByEntryId.get(tag.entry_id);
            if (existing) existing.push(view);
            else tagsByEntryId.set(tag.entry_id, [view]);
        }

        return tagsByEntryId;
    }

    async getEntryById(entryId: number, userId: number): Promise<Entry | null> {
        if (parsePositiveInt32(entryId) == null) return null;
        const repositoryEntry = await this.entryRepository.getEntryById(entryId, userId);
        if (repositoryEntry == null) return null;

        return {
            Id: repositoryEntry.id,
            TimeBucketId: repositoryEntry.time_bucket_id,
            UserId: repositoryEntry.user_id,
            StartTime: repositoryEntry.start_time,
            EndTime: repositoryEntry.end_time,
            Description: repositoryEntry.description,
        }
    }

    async getEntryViewModelById(entryId: number, userId: number): Promise<EditEntryView | null> {
        if (parsePositiveInt32(entryId) == null) return null;
        const entry = await this.entryRepository.getEntryById(entryId, userId);
        if (entry == null) return null;

        const entryTags = await this.tagRepository.getEntryTagsByEntryId(entryId);

        return {
            Id: entry.id,
            StartTime: entry.start_time,
            EndTime: entry.end_time,
            Description: entry.description,
            TimeBucketId: entry.time_bucket_id,
            TagIds: entryTags.map((tag) => tag.tag_id)
        }
    }

    async getTodayEntries(userId: number): Promise<EntryView[]> {
        const timeline = await this.timezoneService.getTimeline(userId);
        const userSettings = await this.settingsRepository.getSettingsByUserId(userId);

        const now = Math.floor(DateTime.now().toSeconds());
        const { dayStart, nextDayStart } = timeline.bounds(timeline.dateAt(now));

        // Bounded at both ends. These queries used to have a lower bound only,
        // so "today" meant every entry from this morning onwards — a manually
        // created future entry showed up in today's list and never left it.
        // Which entries today owns, and under split_time the part of each
        // inside it, is the account's "Entry Day Ownership" setting, applied
        // by the same rule as every report (`entryOwnership.ts`).
        const owned = ownedParts(
            await this.entryRepository.getEntriesWithBucketOverlappingRange(userId, dayStart, nextDayStart),
            { start: dayStart, end: nextDayStart },
            entryFillTypeOf(userSettings),
        );

        const tagsByEntryId = await this.getTagsByEntryId(owned.map(({ entry }) => entry.id));
        return owned.map(({ entry, part }) => this.toEntryView(entry, tagsByEntryId.get(entry.id) ?? [], part, timeline));
    }

    async getSummaryEntries(userId: number, input: SummaryEntriesInput): Promise<EntryView[]> {
        if (input.date !== undefined && !isIsoDate(input.date)) {
            return [];
        }

        let minimumDuration = 0;
        if (input.minimumDuration !== undefined) {
            const parsedMin = parseSafeIntegerParam(input.minimumDuration);
            if (parsedMin == null || parsedMin < 0) return [];
            minimumDuration = parsedMin;
        }

        let rangeStart: number;
        let rangeEnd: number;
        let timeline: TimezoneTimeline | undefined;

        if (input.startTime == null) {
            timeline = await this.timezoneService.getTimeline(userId);
            const targetDate = input.date ?? timeline.dateAt(Math.floor(DateTime.now().toSeconds()));
            const dayBoundaries = timeline.bounds(targetDate);
            rangeStart = dayBoundaries.dayStart;
            rangeEnd = dayBoundaries.nextDayStart;
        } else {
            const parsedStart = parseSafeIntegerParam(input.startTime);
            const parsedEnd = parseSafeIntegerParam(input.endTime);
            if (parsedStart == null || parsedEnd == null) return [];
            rangeStart = parsedStart;
            rangeEnd = parsedEnd;
        }

        // An empty or reversed range holds nothing, though the overlap query
        // would return what spans its bounds.
        const range = { start: rangeStart, end: rangeEnd };
        if (!(range.start < range.end)) return [];

        // The same "longer than" rule both ways, on the entry's whole length.
        const overlapping = await this.entryRepository.getEntriesWithBucketOverlappingRange(userId, range.start, range.end, minimumDuration);
        // Without `overlapping`, the entries the range owns under the
        // account's "Entry Day Ownership" setting, as the day views list them.
        const owned = input.overlapping === true
            ? overlapping.map((entry) => ({ entry, part: entry }))
            : ownedParts(overlapping, range, entryFillTypeOf(await this.settingsRepository.getSettingsByUserId(userId)));

        const tagsByEntryId = await this.getTagsByEntryId(owned.map(({ entry }) => entry.id));

        // Real entries only. The running flow is deliberately not appended here: its id is a
        // flow id, and callers treat every Id in this list as an entry id (entry/edit,
        // entry/delete, entry/split). Clients that want to show it fetch flow/current.
        return owned.map(({ entry, part }) => this.toEntryView(entry, tagsByEntryId.get(entry.id) ?? [], part, timeline));
    }

    async searchEntries(userId: number, filters: EntrySearchInput): Promise<QueryResultView> {
        const entries = await this.entryRepository.searchEntriesWithBucket(userId, filters);

        const tagsByEntryId = await this.getTagsByEntryId(entries.map((entry) => entry.id));
        const views = entries.map((entry) => this.toEntryView(entry, tagsByEntryId.get(entry.id) ?? []));
        const totalDuration = views.reduce((accumulator, entry) => accumulator + (entry.EndTime - entry.StartTime), 0);

        return {
            Query: views,
            EntryCount: views.length,
            TotalDuration: totalDuration,
            FormattedDuration: formatDuration(totalDuration),
        };
    }

    async createEntry(userId: number, input: CreateEntryInput): Promise<number | null> {
        const timeBucketId = parsePositiveInt32(input.timeBucketId);
        const newTags = parsePositiveInt32Array(input.newTags);
        const description = parseOptionalBoundedString(input.description);
        if (timeBucketId == null || newTags == null || !description.ok) return null;

        const validateInterval = input.quickEntry ? quickEntryIntervalProblem : entryIntervalProblem;
        // Use one time check for the write and its cache scope.
        const problem = validateInterval(input.startTime, input.endTime, Math.floor(Date.now() / 1000));
        if (problem != null) return null;

        const normalizedInput: CreateEntryInput = {
            ...input,
            timeBucketId,
            description: description.value ?? null,
            newTags,
        };
        const scope = async () => [{ start: normalizedInput.startTime, end: normalizedInput.endTime }];
        return await this.dayCacheService.mutate(userId, async () => this.createEntryLocked(userId, normalizedInput), scope);
    }

    private async createEntryLocked(userId: number, input: CreateEntryInput): Promise<number | null> {
        // Deleted buckets are intentionally allowed (matching entry edit); only ownership is enforced.
        const bucket = await this.bucketRepository.getBucketById(input.timeBucketId, userId);
        if (bucket == null) return null;

        const databaseTags = await this.tagRepository.getTagsByIds(input.newTags, userId);
        if (input.newTags.length !== databaseTags.length) return null;

        const entry = {
            user_id: userId,
            time_bucket_id: input.timeBucketId,
            description: input.description ?? null,
            start_time: input.startTime,
            end_time: input.endTime,
        };
        if (input.quickEntry || input.reuseIdentical) {
            // The cache mutation holds the account lock through commit. A
            // simultaneous submission checks after the first entry and its
            // tags are visible, including across separate server instances.
            const candidates = (await this.entryRepository.getEntriesWithSameTimes(entry))
                .filter((candidate) => (candidate.description ?? "") === (entry.description ?? ""));
            if (candidates.length) {
                const tagsByEntry = await this.getTagsByEntryId(candidates.map(({ id }) => id));
                const identical = candidates.find(({ id }) => {
                    const savedTags = new Set((tagsByEntry.get(id) ?? []).map(({ Id }) => Id));
                    return savedTags.size === input.newTags.length && input.newTags.every((tag) => savedTags.has(tag));
                });
                if (identical) return identical.id;
            }
        }

        const newEntryId = await this.transactionManager.run(async () => {
            const entryId = await this.entryRepository.createEntry(entry);

            if (input.newTags.length > 0) {
                await this.tagRepository.createEntryTags(entryId, input.newTags);
            }

            return entryId;
        });

        return newEntryId;
    }

    async editEntry(userId: number, input: EditEntryInput): Promise<EditEntryResult> {
        const invalid = { success: false, reason: "invalid" } as const;
        const id = parsePositiveInt32(input.id);
        if (id == null) return invalid;
        if (input.timeBucketId != null && parsePositiveInt32(input.timeBucketId) == null) return invalid;
        if (input.startTime != null && parseSafeInteger(input.startTime) == null) return invalid;
        if (input.endTime != null && parseSafeInteger(input.endTime) == null) return invalid;
        const description = parseOptionalBoundedString(input.description);
        if (!description.ok) return invalid;
        const newTags = input.newTags === undefined ? undefined : parsePositiveInt32Array(input.newTags, Number.MAX_SAFE_INTEGER);
        if (input.newTags !== undefined && newTags == null) return invalid;

        const normalizedInput: EditEntryInput = {
            ...input,
            id,
            description: description.value,
            newTags: newTags ?? undefined,
        };

        // The days of the interval stored now and of the one requested. Read
        // under the cache lock, which every entry write takes, so no other
        // edit can move the entry between this read and the write.
        return await this.dayCacheService.mutate(userId, async () => this.editEntryLocked(userId, normalizedInput), async () => {
            const entry = await this.entryRepository.getEntryById(normalizedInput.id, userId);
            if (entry == null) return [];
            const stored = { start: entry.start_time, end: entry.end_time };
            const requested = { start: normalizedInput.startTime ?? entry.start_time, end: normalizedInput.endTime ?? entry.end_time };
            const moved = requested.start !== stored.start || requested.end !== stored.end;
            // Only a move the bounds allow names its days: the scope is worked
            // out before the checks below.
            const allowed = entryIntervalProblem(requested.start, requested.end, Math.floor(Date.now() / 1000), editableDuration(stored.start, stored.end)) == null;
            return moved && allowed ? [stored, requested] : [stored];
        });
    }

    private async editEntryLocked(userId: number, input: EditEntryInput): Promise<EditEntryResult> {
        const invalid = { success: false, reason: "invalid" } as const;
        const entry = await this.entryRepository.getEntryByIdUnscoped(input.id);

        if (entry == null || entry.user_id !== userId) return invalid;

        // Checked against the row read under the account's cache lock, which
        // every entry write takes: nothing can change it between here and the
        // write below.
        if (input.expected != null && await this.changedElsewhere(entry, input.expected)) {
            return { success: false, reason: "conflict" };
        }

        // The same interval rule `createEntry` enforces, applied to the values
        // this edit would actually store: an absent field keeps the stored one.
        // Without this an entry can be edited into `end_time < start_time`, and
        // every duration derived from it — totals, goal percentages, the
        // day-record cache — comes out negative.
        const resolvedStartTime = input.startTime ?? entry.start_time;
        const resolvedEndTime = input.endTime ?? entry.end_time;
        if (!(resolvedStartTime < resolvedEndTime)) return invalid;

        // The time bounds `createEntry` enforces, when this edit moves the
        // entry. An edit that keeps its times (say, of the description) still
        // works on an entry stored before the bounds existed, and one already
        // longer than the cap, such as a long forgotten timer, may still be
        // moved or shortened, just not lengthened (`editableDuration`).
        const timesChanged = resolvedStartTime !== entry.start_time || resolvedEndTime !== entry.end_time;
        const longestAllowed = editableDuration(entry.start_time, entry.end_time);
        if (
            timesChanged
            && entryIntervalProblem(resolvedStartTime, resolvedEndTime, Math.floor(Date.now() / 1000), longestAllowed) != null
        ) {
            return invalid;
        }

        // Omitted, the entry keeps its tags: an edit of the description alone
        // has no business rewriting them. When a legacy entry already holds
        // more than MAX_TAGS_PER_ENTRY tags, resubmitting that exact tag set
        // unchanged is allowed (skipping both `getTagsByIds` and the rewrite so
        // oversized `IN (...)` lists never reach PostgreSQL).
        let tagsToWrite: number[] | null = input.newTags ?? null;
        if (tagsToWrite != null) {
            if (tagsToWrite.length > MAX_TAGS_PER_ENTRY) {
                const stored = (await this.tagRepository.getEntryTagsByEntryId(entry.id))
                    .map((entryTag) => entryTag.tag_id);
                if (!sameIdSet(stored, tagsToWrite)) return invalid;
                tagsToWrite = null;
            } else {
                const databaseTags = await this.tagRepository.getTagsByIds(tagsToWrite, userId);
                if (tagsToWrite.length !== databaseTags.length) return invalid;
            }
        }

        if (input.timeBucketId != null) {
            const bucket = await this.bucketRepository.getBucketById(input.timeBucketId, userId);
            if (bucket == null) return invalid;
        }

        // An edit that moves the entry goes through only while it still has
        // the times this one read and checked. Another edit may have moved or
        // shortened it since: an over-cap length allowance would then be
        // stale, an omitted time would pair with a value nobody validated, and
        // the days refreshed below would miss the interval actually replaced.
        // A refused edit is retried by the client against the fresh times.
        const expectedTimes = timesChanged ? { start_time: entry.start_time, end_time: entry.end_time } : undefined;

        const written = await this.transactionManager.run(async () => {
            // Times this edit does not change are left out of the write, so a
            // description or bucket edit cannot put back the times it read over
            // a correction committed since (an over-long entry shortened, say).
            const updated = await this.entryRepository.updateEntry(input.id, {
                description: input.description ?? entry.description,
                time_bucket_id: input.timeBucketId ?? entry.time_bucket_id,
                ...(timesChanged ? { start_time: resolvedStartTime, end_time: resolvedEndTime } : {}),
            }, expectedTimes);
            if (expectedTimes !== undefined && updated == null) return null;

            if (tagsToWrite != null) {
                await this.tagRepository.deleteEntryTagsByEntryId(input.id);
                if (tagsToWrite.length > 0) {
                    await this.tagRepository.createEntryTags(input.id, tagsToWrite);
                }
            }
            return { stored: updated };
        });
        if (written == null) return { success: false, reason: "conflict" };

        return { success: true };
    }

    /**
     * Whether a field the client read (`expected`) has been changed since, by
     * another tab or device. Only the fields given are compared, so edits of
     * different fields both land, while two edits of the same one cannot
     * silently undo each other. A missing description and an empty one are the
     * same, as are tag lists in any order.
     */
    private async changedElsewhere(entry: EntryRow, expected: EditEntryExpectation): Promise<boolean> {
        if (expected.description !== undefined && (expected.description ?? "") !== (entry.description ?? "")) return true;
        if (expected.timeBucketId !== undefined && expected.timeBucketId !== entry.time_bucket_id) return true;
        if (expected.startTime !== undefined && expected.startTime !== entry.start_time) return true;
        if (expected.endTime !== undefined && expected.endTime !== entry.end_time) return true;
        if (expected.tagIds !== undefined) {
            const stored = (await this.tagRepository.getEntryTagsByEntryId(entry.id)).map((entryTag) => entryTag.tag_id);
            if (!sameIdSet(stored, expected.tagIds)) return true;
        }
        return false;
    }

    async splitEntry(userId: number, input: SplitEntryInput): Promise<boolean> {
        const id = parsePositiveInt32(input.id);
        const splitTimestamp = parseSafeInteger(input.splitTimestamp);
        if (id == null || splitTimestamp == null) return false;
        if (input.firstTimeBucketId != null && parsePositiveInt32(input.firstTimeBucketId) == null) return false;
        if (input.secondTimeBucketId != null && parsePositiveInt32(input.secondTimeBucketId) == null) return false;
        const firstDescription = parseOptionalBoundedString(input.firstDescription);
        const secondDescription = parseOptionalBoundedString(input.secondDescription);
        if (!firstDescription.ok || !secondDescription.ok) return false;

        const normalizedInput: SplitEntryInput = {
            ...input,
            id,
            splitTimestamp,
            firstDescription: firstDescription.value,
            secondDescription: secondDescription.value,
        };

        return await this.dayCacheService.mutate(userId, async () => this.splitEntryLocked(userId, normalizedInput), async () => {
            const entry = await this.entryRepository.getEntryById(normalizedInput.id, userId);
            return entry ? [{ start: entry.start_time, end: entry.end_time }] : [];
        });
    }

    private async splitEntryLocked(userId: number, input: SplitEntryInput): Promise<boolean> {
        const entry = await this.entryRepository.getEntryByIdUnscoped(input.id);

        if (entry == null) return false;
        if (entry.user_id !== userId) return false;

        // The split point has to lie strictly inside the entry. Outside it, one
        // half runs backwards and the other is longer than the original; on
        // either edge, one half is zero-length — which is what `createEntry`
        // refuses too.
        if (!(entry.start_time < input.splitTimestamp && input.splitTimestamp < entry.end_time)) return false;

        const providedBucketIds = [input.firstTimeBucketId, input.secondTimeBucketId]
            .filter((bucketId): bucketId is number => bucketId != null);
        for (const bucketId of new Set(providedBucketIds)) {
            const bucket = await this.bucketRepository.getBucketById(bucketId, userId);
            if (bucket == null) return false;
        }

        const existingEntryTags = await this.tagRepository.getEntryTagsByEntryId(input.id);

        await this.transactionManager.run(async () => {
            const newEntryOneId = await this.entryRepository.createEntry({
                user_id: userId,
                time_bucket_id: input.firstTimeBucketId ?? entry.time_bucket_id,
                description: input.firstDescription ?? entry.description ?? null,
                start_time: entry.start_time,
                end_time: input.splitTimestamp,
            });

            const newEntryTwoId = await this.entryRepository.createEntry({
                user_id: userId,
                time_bucket_id: input.secondTimeBucketId ?? entry.time_bucket_id,
                description: input.secondDescription ?? entry.description ?? null,
                start_time: input.splitTimestamp,
                end_time: entry.end_time,
            });

            if (existingEntryTags.length > 0) {
                const tagIds = existingEntryTags.map((entryTag) => entryTag.tag_id);
                await this.tagRepository.createEntryTags(newEntryOneId, tagIds);
                await this.tagRepository.createEntryTags(newEntryTwoId, tagIds);
            }

            await this.tagRepository.deleteEntryTagsByEntryId(input.id);
            await this.entryRepository.deleteEntryByIdUnscoped(input.id);
        });

        return true;
    }

    async deleteEntryById(entryId: number, userId: number): Promise<boolean> {
        if (parsePositiveInt32(entryId) == null) return false;
        return await this.dayCacheService.mutate(userId, async () => this.deleteEntryByIdLocked(entryId, userId), async () => {
            const entry = await this.entryRepository.getEntryById(entryId, userId);
            return entry ? [{ start: entry.start_time, end: entry.end_time }] : [];
        });
    }

    private async deleteEntryByIdLocked(entryId: number, userId: number): Promise<boolean> {
        const entry = await this.entryRepository.getEntryById(entryId, userId);
        if (entry == null) return false;

        return await this.transactionManager.run(async () => {
            const deleteEntryTagsResult = await this.tagRepository.deleteEntryTagsByEntryId(entryId);
            const deleteEntryResult =
                deleteEntryTagsResult
                && await this.entryRepository.deleteEntryById(entryId, userId);

            return deleteEntryTagsResult && deleteEntryResult;
        });
    }

    async getHourlyBucketHeatmap(
        userId: number,
        startTimestamp: number,
        endTimestamp: number,
        zone: TimezoneTimeline,
    ): Promise<HourlyHeatmapView> {
        const entries = await this.entryRepository.getEntriesWithBucketOverlappingRange(
            userId,
            startTimestamp,
            endTimestamp,
        );

        // weeklyTotals[dayIndex 0=Mon..6=Sun][hour 0..23] -> Map<bucketId, seconds>
        const weeklyTotals: Map<number, number>[][] = Array.from({ length: 7 }, () =>
            Array.from({ length: 24 }, () => new Map<number, number>()),
        );
        const bucketMeta = new Map<number, HourlyHeatmapBucket>();
        let slices = 0;

        for (const entry of entries) {
            if (entry.time_bucket_id == null) continue;
            const bucketId = entry.time_bucket_id;

            // Clamp the entry to the requested range, then walk it hour-by-hour
            // in the user's timezone so that time spanning hour/day boundaries is
            // attributed to each slot it actually occupies. An entry with no
            // time inside the range (a skipped date's range is empty) stays
            // out of the legend too.
            const segmentStart = Math.max(entry.start_time, startTimestamp);
            const segmentEnd = Math.min(entry.end_time, endTimestamp);
            if (segmentEnd <= segmentStart) continue;

            if (!bucketMeta.has(bucketId)) {
                bucketMeta.set(bucketId, {
                    Id: bucketId,
                    Name: entry.time_bucket_name ?? "Unknown",
                    Color: entry.time_bucket_color ?? "#888888",
                });
            }

            let timestamp = segmentStart;
            while (timestamp < segmentEnd) {
                // Count clock slices, not entries: even one legacy timer can
                // span years. Let other requests run between batches.
                if (++slices % 512 === 0) await scheduler.yield();
                const currentZone = zone.zoneAt(timestamp);
                const cursor = DateTime.fromSeconds(timestamp, { zone: currentZone });
                // The next hour mark on the clock in force now. Not
                // startOf("hour") + 1h: in the repeated half hour of a
                // 30-minute rollback (Lord Howe) Luxon takes the hour's start
                // at the earlier offset, and the step lands where it began.
                const offsetSeconds = cursor.offset * 60;
                const nextHour = timestamp + 3600 - ((((timestamp + offsetSeconds) % 3600) + 3600) % 3600);
                const nextChange = zone.nextChangeAfter(timestamp);
                const sliceEnd = Math.min(nextHour, nextChange, segmentEnd);
                const durationSeconds = sliceEnd - timestamp;

                if (durationSeconds > 0) {
                    const dayIndex = cursor.weekday % 7; // luxon 1=Mon..7=Sun -> 0=Sun..6=Sat
                    const cell = weeklyTotals[dayIndex]![cursor.hour]!;
                    cell.set(bucketId, (cell.get(bucketId) ?? 0) + durationSeconds);
                }

                timestamp = sliceEnd;
            }
        }

        const winnerOf = (cell: Map<number, number>): number | null => {
            let winner: number | null = null;
            let best = 0;
            for (const [bucketId, seconds] of cell) {
                // Ties resolve to the lower bucket id for deterministic output.
                if (seconds > best || (seconds === best && winner != null && bucketId < winner)) {
                    best = seconds;
                    winner = bucketId;
                }
            }
            return winner;
        };

        const weekly: (number | null)[][] = weeklyTotals.map((dayCells) =>
            dayCells.map((cell) => winnerOf(cell)),
        );

        const combined: (number | null)[] = [];
        for (let hour = 0; hour < 24; hour++) {
            const combinedCell = new Map<number, number>();
            for (let day = 0; day < 7; day++) {
                for (const [bucketId, seconds] of weeklyTotals[day]![hour]!) {
                    combinedCell.set(bucketId, (combinedCell.get(bucketId) ?? 0) + seconds);
                }
            }
            combined.push(winnerOf(combinedCell));
        }

        const buckets = Array.from(bucketMeta.values()).sort((a, b) => a.Name.localeCompare(b.Name));

        return { Buckets: buckets, Weekly: weekly, Combined: combined };
    }
}
