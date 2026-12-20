import { DateTime } from "luxon";
import type { ICompositeService, DayCompositeView } from "./interfaces/ICompositeService";
import type { IPercentageService } from "./interfaces/IPercentageService";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { dataTimeEntryType } from "~~/shared/types/dataTimeEntry.interface";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import { entryFillTypeOf, ownedParts } from "./entryOwnership";

interface CompositeServiceDependencies {
  percentageService: IPercentageService;
  settingsRepository: ISettingsRepository;
  entryRepository: IEntryRepository;
  timezoneService: ITimezoneService;
  transactionManager: ITransactionManager;
}

export class CompositeService implements ICompositeService {

    private percentageService: IPercentageService;
    private settingsRepository: ISettingsRepository;
    private entryRepository: IEntryRepository;
    private timezoneService: ITimezoneService;
    private transactionManager: ITransactionManager;

    constructor({ percentageService, settingsRepository, entryRepository, timezoneService, transactionManager }: CompositeServiceDependencies) {
        this.percentageService = percentageService;
        this.settingsRepository = settingsRepository;
        this.entryRepository = entryRepository;
        this.timezoneService = timezoneService;
        this.transactionManager = transactionManager;
    }

    async getDayComposite(userId: number, date: string): Promise<DayCompositeView> {
        // One snapshot for the timezone history, entry list and scorer: each
        // reads the Entry Day Ownership setting and the entries, and a settings
        // save or an edit committing between them would otherwise answer one
        // day under two rules.
        return await this.transactionManager.runReadOnlySnapshot(async () => this.getDayCompositeInSnapshot(userId, date));
    }

    private async getDayCompositeInSnapshot(userId: number, date: string): Promise<DayCompositeView> {
        const timeline = await this.timezoneService.getTimeline(userId);
        const { dayStart, nextDayStart } = timeline.bounds(date);
        if (!(dayStart < nextDayStart)) {
            return {
                entries: [],
                goalStatuses: [],
                dayPercentage: 0,
            };
        }

        // Calendar label in UTC (matching DayRecordService); bounds carry the historical civil clock.
        const dt = DateTime.fromISO(date, { zone: "utc" });

        // The day's entries under the account's "Entry Day Ownership"
        // setting, with the stored times and the part the day counts (the
        // part inside the day under split_time).
        const fillType = entryFillTypeOf(await this.settingsRepository.getSettingsByUserId(userId));
        const owned = ownedParts(
            await this.entryRepository.getEntriesWithBucketOverlappingRange(userId, dayStart, nextDayStart),
            { start: dayStart, end: nextDayStart },
            fillType,
        );

        const entries: dataTimeEntryType[] = owned.map(({ entry, part }) => ({
            id: entry.id,
            start_time: entry.start_time,
            end_time: entry.end_time,
            owned_start_time: part.start_time,
            owned_end_time: part.end_time,
            description: entry.description,
            time_bucket_id: entry.time_bucket_id,
            time_bucket_name: entry.time_bucket_name,
            time_bucket_code: entry.time_bucket_code,
            time_bucket_color: entry.time_bucket_color,
            formatted_duration: null,
        }));

        // Only a day that has closed should mark an unmet goal as failed.
        const markIncompleteAsFail = Math.floor(DateTime.now().toSeconds()) >= nextDayStart;

        const dayPercentage = await this.percentageService.calculateDayPercentageFromRange(
            userId,
            dt,
            dayStart,
            nextDayStart,
            markIncompleteAsFail,
        );

        const goalStatuses: dataGoalStatusType[] = dayPercentage.goalStatuses.map((goal) => ({
            goalId: goal.goalId,
            name: goal.name,
            code: goal.code,
            color: goal.color,
            min: goal.min,
            max: goal.max,
            status: goal.status,
            complete: goal.complete,
            duration: goal.duration,
            formattedDuration: goal.formattedDuration,
            overrideId: goal.overrideId,
            overrideReason: goal.overrideReason,
            goalAddedUpdated: goal.goalAddedUpdated,
        }));

        return {
            entries: entries,
            goalStatuses: goalStatuses,
            dayPercentage: dayPercentage.totalPercentage,
        };
    }
}
