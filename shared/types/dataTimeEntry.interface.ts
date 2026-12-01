export interface dataTimeEntryType {
    id: number;
    start_time: number;
    end_time: number;
    /**
     * The part of the entry the day counts under the account's "Entry Day
     * Ownership" setting; equal to start_time/end_time unless the setting is
     * `split_time` and the entry crosses midnight.
     */
    owned_start_time: number;
    owned_end_time: number;
    description: string | null;
    time_bucket_id: number | null;
    time_bucket_name: string | null;
    time_bucket_code: string | null;
    time_bucket_color: string | null;
    formatted_duration: string | null;
    tag_ids?: number[];
}