export type CurrentFlowView = {
    Id: number | null;
    StartTime: number | null;
    Duration: number | null;
    Description: string | null;
    TimeBucketId: number | null;
    TimeBucketName: string | null;
    TimeBucketCode: string | null;
    TimeBucketColor: string | null;
    Code: string | null;
    TextVersion: string | null;
    IsRunning: boolean;
    Tags: number[];
};
