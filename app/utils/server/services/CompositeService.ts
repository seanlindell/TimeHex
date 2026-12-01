import { DateTime } from "luxon";
import type { ICompositeService, DayCompositeView } from "./interfaces/ICompositeService";
import type { IPercentageService } from "./interfaces/IPercentageService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { dataTimeEntryType } from "~~/shared/types/dataTimeEntry.interface";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import singleDayTimeStamps from "../../singleDayTimeStamps";
import { entryFillTypeOf, ownedParts } from "./entryOwnership";

interface CompositeServiceDependencies {
  percentageService: IPercentageService;
  settingsRepository: ISettingsRepository;
  entryRepository: IEntryRepository;
  transactionManager: ITransactionManager;
}

export class CompositeService implements ICompositeService {

    private percentageService: IPercentageService;
    private settingsRepository: ISettingsRepository;
    private entryRepository: IEntryRepository;
    private transactionManager: ITransactionManager;

    constructor({ percentageService, settingsRepository, entryRepository, transactionManager }: CompositeServiceDependencies) {
        this.percentageService = percentageService;
        this.settingsRepository = settingsRepository;
        this.entryRepository = entryRepository;
        this.transactionManager = transactionManager;
    }

    async getDayComposite(userId: number, date: string): Promise<DayCompositeView> {
        // One snapshot for the entry list and the scorer: each reads the
        // Entry Day Ownership setting and the entries, and a settings save or
        // an edit committing between them would otherwise answer one day
        // under two rules.
        return await this.transactionManager.runReadOnlySnapshot(async () => this.getDayCompositeInSnapshot(userId, date));
    }

    private async getDayCompositeInSnapshot(userId: number, date: string): Promise<DayCompositeView> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";

        const [year, month, day] = date.split("-").map(Number);
        const dt = DateTime.fromObject({ year, month, day }, { zone: finalTimeZone });

        const { dayStart, nextDayStart } = singleDayTimeStamps(dt, finalTimeZone);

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

        const markIncompleteAsFail =
            DateTime.now().setZone(finalTimeZone).startOf("day").toSeconds() > dt.startOf("day").toSeconds();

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
