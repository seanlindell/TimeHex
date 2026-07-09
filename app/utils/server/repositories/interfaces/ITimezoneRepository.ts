import type { Timezone } from "~~/shared/types/repository/Timezone";
import type { UserTimezoneHistory } from "~~/shared/types/repository/UserTimezoneHistory";

export interface ITimezoneRepository {

    getAllTimezones(): Promise<Timezone[]>;

    getTimezoneByName(name: string): Promise<Timezone | null>;

    /** The timezone name in effect for the user just before `timestamp` (most recent change), or null. */
    getMostRecentTimezoneNameBefore(userId: number, timestamp: number): Promise<string | null>;

    createTimezoneHistory(history: Omit<UserTimezoneHistory, "id">): Promise<boolean>;

    deleteTimezoneHistoryByUserId(userId: number): Promise<boolean>;
}
