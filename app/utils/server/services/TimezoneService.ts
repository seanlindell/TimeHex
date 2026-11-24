import type { Timezone } from "~~/shared/types/service/Timezone";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { ITimezoneRepository } from "../repositories/interfaces/ITimezoneRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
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
}
