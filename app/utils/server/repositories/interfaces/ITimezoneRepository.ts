import type { Timezone } from "~~/shared/types/repository/Timezone";
import type { UserTimezoneHistory } from "~~/shared/types/repository/UserTimezoneHistory";

export interface ITimezoneRepository {

    getAllTimezones(): Promise<Timezone[]>;

    getTimezoneByName(name: string): Promise<Timezone | null>;

    createTimezoneHistory(history: Omit<UserTimezoneHistory, "id">): Promise<boolean>;
}
