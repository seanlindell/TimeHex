import type { Timezone } from "~~/shared/types/service/Timezone";
import type { ITimezoneService, DayTimezones } from "./interfaces/ITimezoneService";
import type { ITimezoneRepository } from "../repositories/interfaces/ITimezoneRepository";

interface TimezoneServiceDependencies {
  timezoneRepository: ITimezoneRepository;
}

export class TimezoneService implements ITimezoneService {

    private timezoneRepository: ITimezoneRepository;

    constructor({ timezoneRepository }: TimezoneServiceDependencies) {
        this.timezoneRepository = timezoneRepository;
    }

    async getAllTimezones(): Promise<Timezone[]> {
        const timezones = await this.timezoneRepository.getAllTimezones();

        return timezones.map((timezone) => ({
            Id: timezone.id,
            Name: timezone.name,
        }));
    }

    async getTimezonesForDay(userId: number, date: string): Promise<DayTimezones> {
        const dayStartUTC = Math.floor(new Date(date + "T00:00:00Z").getTime() / 1000);
        const dayEndUTC = Math.floor(new Date(date + "T23:59:59Z").getTime() / 1000);

        const startTimeZoneName = await this.timezoneRepository.getMostRecentTimezoneNameBefore(userId, dayStartUTC);
        const endTimeZoneName = await this.timezoneRepository.getMostRecentTimezoneNameBefore(userId, dayEndUTC);

        return {
            StartTimeZoneName: startTimeZoneName ?? "America/New_York",
            EndTimeZoneName: endTimeZoneName ?? "America/New_York",
        };
    }
}
