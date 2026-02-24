export interface timeEntryType {
	id: number;
	start_time: number;
	end_time: number;
	description: string;
	time_bucket_id: number;
	time_bucket_name: string;
	time_bucket_code: string;
	time_bucket_color: string;
	formatted_duration: string;
	tag_ids: number[];
}