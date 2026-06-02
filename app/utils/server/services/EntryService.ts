import { DateTime } from "luxon";
import type { Entry } from "~~/shared/types/service/Entry";
import type { EditEntryView } from "~~/shared/types/view/EditEntryView";
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { QueryResultView } from "~~/shared/types/view/QueryResultView";
import type { IEntryRepository, EntryWithBucket } from "../repositories/interfaces/IEntryRepository";
import type { IEntryService, SummaryEntriesInput, EntrySearchInput } from "./interfaces/IEntryService";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import singleDayTimeStamps from "../../singleDayTimeStamps";
import formatDuration from "../../formatDuration";

interface EntryServiceDependencies {
  entryRepository: IEntryRepository;
  tagRepository: ITagRepository;
  settingsRepository: ISettingsRepository;
  flowRepository: IFlowRepository;
}

export class EntryService implements IEntryService {

    private entryRepository: IEntryRepository;
    private tagRepository: ITagRepository;
    private settingsRepository: ISettingsRepository;
    private flowRepository: IFlowRepository;

    constructor({ entryRepository, tagRepository, settingsRepository, flowRepository }: EntryServiceDependencies) {
        this.entryRepository = entryRepository;
        this.tagRepository = tagRepository;
        this.settingsRepository = settingsRepository;
        this.flowRepository = flowRepository;
    }

    private toEntryView(entry: EntryWithBucket): EntryView {
        return {
            Id: entry.id,
            StartTime: entry.start_time,
            EndTime: entry.end_time,
            Description: entry.description,
            TimeBucketId: entry.time_bucket_id,
            TimeBucketName: entry.time_bucket_name,
            TimeBucketCode: entry.time_bucket_code,
            TimeBucketColor: entry.time_bucket_color,
        };
    }

    async getEntryById(entryId: number, userId: number): Promise<Entry | null> {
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
        const entry = await this.entryRepository.getEntryById(entryId, userId);
        if (entry == null) return null;

        const entryTags = await this.tagRepository.getEntryTagsByEntryId(entryId);

        return {
            Id: entry.id,
            StartTime: entry.start_time,
            EndTime: entry.end_time,
            Description: entry.description ?? undefined,
            TimeBucketId: entry.time_bucket_id,
            TagIds: entryTags.map((tag) => tag.tag_id)
        }
    }

    async getTodayEntries(userId: number): Promise<EntryView[]> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const userSettings = await this.settingsRepository.getSettingsByUserId(userId);

        const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";
        const { dayStart } = singleDayTimeStamps(DateTime.now().setZone(finalTimeZone), finalTimeZone);

        const fillType = userSettings?.entry_fill_type;

        const entries = fillType === "start_time"
            ? await this.entryRepository.getEntriesWithBucketAfterStartTime(userId, dayStart)
            : await this.entryRepository.getEntriesWithBucketAfterEndTime(userId, dayStart);

        const views = entries.map((entry) => this.toEntryView(entry));

        if (fillType === "split_time" && views.length > 0 && views[0]!.StartTime < dayStart) {
            views[0]!.StartTime = dayStart;
        }

        return views;
    }

    async getSummaryEntries(userId: number, input: SummaryEntriesInput): Promise<EntryView[]> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";

        let startTime = input.startTime;
        let endTime = input.endTime;

        let baseDate = null;
        if (input.date !== undefined) {
            const [year, month, day] = input.date.split("-").map(Number);
            baseDate = DateTime.fromObject({ year, month, day }, { zone: finalTimeZone });
        }
        baseDate = baseDate ?? DateTime.now().setZone(finalTimeZone);

        if (startTime == null) {
            const dayBoundaries = singleDayTimeStamps(
                baseDate.isValid ? baseDate.setZone(finalTimeZone) : DateTime.now().setZone(finalTimeZone),
                finalTimeZone,
            );
            startTime = Math.floor(dayBoundaries.dayStart);
            endTime = Math.floor(dayBoundaries.dayEnd);
        }

        const entries = await this.entryRepository.getEntriesWithBucketByEndTimeRange(
            userId,
            startTime,
            endTime,
            input.minimumDuration ?? 0,
        );

        const views = entries.map((entry) => this.toEntryView(entry));

        const current = await this.flowRepository.getCurrentFlowWithBucket(userId);
        if (current != null) {
            if (baseDate.toFormat("yyyy-MM-dd") == DateTime.now().setZone(finalTimeZone).toFormat("yyyy-MM-dd")) {
                views.push({
                    Id: current.flow.id,
                    StartTime: current.flow.start_time,
                    EndTime: DateTime.now().toSeconds(),
                    Description: current.flow.description,
                    TimeBucketId: current.bucket?.id ?? null,
                    TimeBucketName: current.bucket?.name ?? null,
                    TimeBucketCode: current.bucket?.code ?? null,
                    TimeBucketColor: current.bucket?.color ?? null,
                });
            }
        }

        return views;
    }

    async searchEntries(userId: number, filters: EntrySearchInput): Promise<QueryResultView> {
        const entries = await this.entryRepository.searchEntriesWithBucket(userId, filters);

        const views = entries.map((entry) => this.toEntryView(entry));
        const totalDuration = views.reduce((accumulator, entry) => accumulator + (entry.EndTime - entry.StartTime), 0);

        return {
            Query: views,
            EntryCount: views.length,
            TotalDuration: totalDuration,
            FormattedDuration: formatDuration(totalDuration),
        };
    }

    async deleteEntryById(entryId: number, userId: number): Promise<boolean> {
        const entry = await this.entryRepository.getEntryById(entryId, userId);
        if (entry == null) return false;

        const deleteEntryTagsResult = await this.tagRepository.deleteEntryTagsByEntryId(entryId);
        const deleteEntryResult =
            deleteEntryTagsResult
            && await this.entryRepository.deleteEntryById(entryId, userId);

        return deleteEntryTagsResult && deleteEntryResult;
    }
}
