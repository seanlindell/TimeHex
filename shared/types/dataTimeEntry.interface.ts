export interface dataTimeEntryType {
    id: number;
    start_time: number;
    end_time: number;
    description: string | null;
    time_bucket_id: number | null;
    time_bucket_name: string | null;
    time_bucket_code: string | null;
    time_bucket_color: string | null;
    formatted_duration: string | null;
    tag_ids?: number[];
}