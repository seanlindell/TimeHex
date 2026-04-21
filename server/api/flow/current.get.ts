import { db } from "#shared/db/index";
import { flowTags, timeBuckets, timeFlows } from "#shared/db/schema";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import { DateTime } from "luxon";
import formatDuration from "~/utils/formatDuration";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const flow = await db
		.select()
		.from(timeFlows)
		.where(eq(timeFlows.user_id, user.id))
		.leftJoin(timeBuckets, eq(timeFlows.time_bucket_id, timeBuckets.id))
		.limit(1);

	if (flow.length < 1) {
		return {
			id: null,
			start_time: null,
			duration: null,
			description: null,
			time_bucket_id: null,
			time_bucket_name: null,
			time_bucket_code: null,
			time_bucket_color: null,
			code: null,
			text_version: null,
			is_running: false,
			tags: [],
		};
	}
	
	const tagsForFlow = await db
		.select()
		.from(flowTags)
		.where(eq(flowTags.flow_id, flow[0]!.time_flows.id));


	const flowFormatted = flow.map((flow) => {
		return {
			id: flow.time_flows.id,
			start_time: flow.time_flows.start_time,
			duration: DateTime.now().toSeconds() - flow.time_flows.start_time,
			description: flow.time_flows.description,
			time_bucket_id: flow.time_buckets?.id,
			time_bucket_name: flow.time_buckets?.name,
			time_bucket_code: flow.time_buckets?.code,
			time_bucket_color: flow.time_buckets?.color,
			code: flow.time_buckets?.code,
			text_version:
				flow.time_buckets?.name +
				": " +
				formatDuration(DateTime.now().toSeconds() - flow.time_flows.start_time),
			is_running: true,
			tags: tagsForFlow.map((tag) => tag.tag_id),
		};
	});

	return flowFormatted[0];
});
