import type { EntryTagView } from "./EntryTagView";

/** An entry joined with its (nullable) time bucket columns, for display. */
export type EntryView = {
    Id: number;
    /** The entry's stored start, the value an edit sends back. */
    StartTime: number;
    /** The entry's stored end, the value an edit sends back. */
    EndTime: number;
    /**
     * The part of the entry the requested day or range counts under the
     * account's "Entry Day Ownership" setting, for display and totals. Equal
     * to StartTime/EndTime unless the setting is `split_time` and the entry
     * crosses an edge of the range.
     */
    OwnedStartTime: number;
    OwnedEndTime: number;
    /** Day summaries carry the account zones at the owned endpoints. */
    OwnedStartZone?: string;
    OwnedEndZone?: string;
    Description: string | null;
    TimeBucketId: number | null;
    TimeBucketName: string | null;
    TimeBucketCode: string | null;
    TimeBucketColor: string | null;
    Tags: EntryTagView[];
};
