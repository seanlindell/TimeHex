import type { EntryTagView } from "./EntryTagView";

/** An entry joined with its (nullable) time bucket columns, for display. */
export type EntryView = {
    Id: number;
    StartTime: number;
    EndTime: number;
    Description: string | null;
    TimeBucketId: number | null;
    TimeBucketName: string | null;
    TimeBucketCode: string | null;
    TimeBucketColor: string | null;
    Tags: EntryTagView[];
};
