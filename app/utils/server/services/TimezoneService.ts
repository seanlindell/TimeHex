import { DateTime } from "luxon";
import type { Timezone } from "~~/shared/types/service/Timezone";
import type { DayBoundsView } from "~~/shared/types/view/DayBoundsView";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { ITimezoneRepository } from "../repositories/interfaces/ITimezoneRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import isIsoDate from "~~/shared/utils/isIsoDate";
import { TimezoneTimeline } from "./timezoneTimeline";

interface TimezoneServiceDependencies {
    timezoneRepository: ITimezoneRepository;
    settingsRepository: ISettingsRepository;
}

/** Last resort for an account with neither settings nor timezone history. */
export const DEFAULT_TIMEZONE_NAME = "America/New_York";

export class TimezoneService implements ITimezoneService {
    constructor(private dependencies: TimezoneServiceDependencies) {}

    async getAllTimezones(): Promise<Timezone[]> {
        const timezones = await this.dependencies.timezoneRepository.getAllTimezones();
        return timezones.map((timezone) => ({ Id: timezone.id, Name: timezone.name }));
    }

    async getTimeline(userId: number): Promise<TimezoneTimeline> {
        const history = await this.dependencies.timezoneRepository.getTimezoneHistory(userId);
        const settings = history.length === 0 ? await this.dependencies.settingsRepository.getUserTimezone(userId) : null;
        return new TimezoneTimeline(history.map((row) => ({ ChangedAt: row.changed_at, Zone: row.zone })), settings?.timezoneName ?? DEFAULT_TIMEZONE_NAME);
    }

    async getDayBounds(userId: number, date: string): Promise<DayBoundsView | null> {
        if (!isIsoDate(date)) return null;
        const timeline = await this.getTimeline(userId);
        const { dayStart, nextDayStart } = timeline.bounds(date);
        const zones = timeline.zones().map((change) => ({ Since: change.ChangedAt, Name: change.Zone }));
        if (!(dayStart < nextDayStart)) {
            return { DayStart: dayStart, NextDayStart: nextDayStart, Morning: dayStart, Zones: zones };
        }
        const zone = timeline.zoneAt(dayStart);
        const nine = Math.floor(DateTime.fromISO(`${date}T09:00:00`, { zone }).toSeconds());
        // Clamp into the day so an eastward jump starting after 09:00 or a
        // shortened day ending before it still yields a bound inside the day.
        const morning = Math.min(Math.max(nine, dayStart), nextDayStart);
        return { DayStart: dayStart, NextDayStart: nextDayStart, Morning: morning, Zones: zones };
    }
}
