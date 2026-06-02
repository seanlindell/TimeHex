import { DateTime } from "luxon";
import type { ICompositeService, DayCompositeView } from "./interfaces/ICompositeService";
import type { IGoalService } from "./interfaces/IGoalService";
import type { IPercentageService } from "./interfaces/IPercentageService";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "../repositories/interfaces/IEntryRepository";
import type { dataTimeEntryType } from "~~/shared/types/dataTimeEntry.interface";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import singleDayTimeStamps from "../../singleDayTimeStamps";
import formatDuration from "../../formatDuration";

interface CompositeServiceDependencies {
  goalService: IGoalService;
  percentageService: IPercentageService;
  settingsRepository: ISettingsRepository;
  entryRepository: IEntryRepository;
}

export class CompositeService implements ICompositeService {

    private goalService: IGoalService;
    private percentageService: IPercentageService;
    private settingsRepository: ISettingsRepository;
    private entryRepository: IEntryRepository;

    constructor({ goalService, percentageService, settingsRepository, entryRepository }: CompositeServiceDependencies) {
        this.goalService = goalService;
        this.percentageService = percentageService;
        this.settingsRepository = settingsRepository;
        this.entryRepository = entryRepository;
    }

    async getDayComposite(userId: number, date: string): Promise<DayCompositeView> {
        const userTimezone = await this.settingsRepository.getUserTimezone(userId);
        const finalTimeZone = userTimezone?.timezoneName ?? "America/New_York";

        const [year, month, day] = date.split("-").map(Number);
        const dt = DateTime.fromObject({ year, month, day }, { zone: finalTimeZone });

        let { dayStart, dayEnd } = singleDayTimeStamps(dt, finalTimeZone);
        dayStart = Math.floor(dayStart);
        dayEnd = Math.floor(dayEnd);

        const repoEntries = await this.entryRepository.getEntriesWithBucketByEndTimeRange(userId, dayStart, dayEnd, 0);

        const entries: dataTimeEntryType[] = repoEntries.map((entry) => ({
            id: entry.id,
            start_time: entry.start_time,
            end_time: entry.end_time,
            description: entry.description,
            time_bucket_id: entry.time_bucket_id,
            time_bucket_name: entry.time_bucket_name,
            time_bucket_code: entry.time_bucket_code,
            time_bucket_color: entry.time_bucket_color,
            formatted_duration: null,
        }));

        const dayOfWeek = dt.weekday;
        const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;

        const timeGoalData = await this.goalService.getActiveGoalsWithRelations(userId, Math.floor(dt.endOf("day").toSeconds()));

        const goalStatuses: dataGoalStatusType[] = [];

        for (const timeGoal of timeGoalData) {
            let sum = 0;

            for (const timeGoalBuckets of timeGoal.timeGoalBuckets) {
                for (const timeEntry of entries) {
                    if (timeEntry.time_bucket_id === timeGoalBuckets.timeBucket.id) {
                        sum += timeEntry.end_time - timeEntry.start_time;
                    }
                }
            }

            let timeGoalMinRange: number | null = null;
            let timeGoalMaxRange: number | null = null;

            switch (timeGoal.timeGoalRanges[0]?.time_type) {
                case "all_days":
                    timeGoalMinRange = timeGoal.timeGoalRanges[0]!.minimum;
                    timeGoalMaxRange = timeGoal.timeGoalRanges[0]!.maximum;
                    break;
                case "weekdays":
                case "weekends":
                    timeGoalMinRange = timeGoal.timeGoalRanges[isWeekend ? 1 : 0]!.minimum;
                    timeGoalMaxRange = timeGoal.timeGoalRanges[isWeekend ? 1 : 0]!.maximum;
                    break;
                case "monday":
                case "tuesday":
                case "wednesday":
                case "thursday":
                case "friday":
                case "saturday":
                case "sunday":
                    timeGoalMinRange = timeGoal.timeGoalRanges[dayOfWeek - 1]!.minimum;
                    timeGoalMaxRange = timeGoal.timeGoalRanges[dayOfWeek - 1]!.maximum;
                    break;
            }

            let goalStatus = "incomplete";
            let goalComplete = false;
            if (
                (timeGoalMaxRange == null || sum <= timeGoalMaxRange) &&
                (timeGoalMinRange == null || sum >= timeGoalMinRange)
            ) {
                goalComplete = true;
                goalStatus = "complete";
            } else if (timeGoalMaxRange != null && sum > timeGoalMaxRange) {
                goalStatus = "over";
            }
            if (
                goalStatus === "incomplete" &&
                DateTime.now().setZone(finalTimeZone).startOf("day").toSeconds() >
                    dt.startOf("day").toSeconds()
            ) {
                goalStatus = "fail";
            }

            goalStatuses.push({
                name: timeGoal.name,
                code: timeGoal.code,
                color: timeGoal.color,
                min: timeGoalMinRange,
                max: timeGoalMaxRange,
                status: goalStatus,
                complete: goalComplete,
                duration: sum,
                formattedDuration: formatDuration(sum),
            });
        }

        const dayPercentage = await this.percentageService.calculateDayPercentage(userId, dt);

        return {
            entries: entries,
            goalStatuses: goalStatuses,
            dayPercentage: dayPercentage,
        };
    }
}
