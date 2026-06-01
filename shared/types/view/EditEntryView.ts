export type EditEntryView = {
    Id: number | undefined;
    StartTime: number;
    EndTime: number;
    Description: string | undefined;
    TimeBucketId: number | undefined;
    TagIds: number[];
}