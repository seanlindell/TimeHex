import type { Timezone } from "~~/shared/types/service/Timezone";
import type { TimezoneTimeline } from "../timezoneTimeline";

export interface ITimezoneService {
    getAllTimezones(): Promise<Timezone[]>;
    /** One history read per reporting operation; never cache across requests. */
    getTimeline(userId: number): Promise<TimezoneTimeline>;
}
