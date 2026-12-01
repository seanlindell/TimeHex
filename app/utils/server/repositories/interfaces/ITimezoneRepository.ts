import type { TimezoneHistoryRow } from "~~/shared/types/repository/TimezoneHistoryRow";
import type { Timezone } from "~~/shared/types/repository/Timezone";
import type { UserTimezoneHistory } from "~~/shared/types/repository/UserTimezoneHistory";

export interface ITimezoneRepository {

    getAllTimezones(): Promise<Timezone[]>;

    getTimezoneById(id: number): Promise<Timezone | null>;

    getTimezoneByName(name: string): Promise<Timezone | null>;

    /** Chronological history; id breaks ties between changes in the same second. */
    getTimezoneHistory(userId: number): Promise<TimezoneHistoryRow[]>;

    createTimezoneHistory(history: Omit<UserTimezoneHistory, "id">): Promise<boolean>;

    deleteTimezoneHistoryByUserId(userId: number): Promise<boolean>;
}
