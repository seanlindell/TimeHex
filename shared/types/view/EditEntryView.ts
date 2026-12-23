export type EditEntryView = {
    Id: number | undefined;
    StartTime: number;
    EndTime: number;
    Description: string | null;
    TimeBucketId: number | undefined;
    TagIds: number[];
}