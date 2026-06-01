export type Entry = {
    id: number;
    time_bucket_id: number;
    user_id: number;
    start_time: number;
    end_time: number;
    description: string | null;
};