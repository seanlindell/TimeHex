import type { Timezone } from "~~/shared/types/service/Timezone";
import type { DayBoundsView } from "~~/shared/types/view/DayBoundsView";
import type { TimezoneTimeline } from "../timezoneTimeline";

export interface ITimezoneService {
    getAllTimezones(): Promise<Timezone[]>;
    /** One history read per reporting operation; never cache across requests. */
    getTimeline(userId: number): Promise<TimezoneTimeline>;
    /** Boundaries of a reporting calendar date (`yyyy-MM-dd`) in the account's timezone history, or null for an invalid date. */
    getDayBounds(userId: number, date: string): Promise<DayBoundsView | null>;
}
