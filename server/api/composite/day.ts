import authorizeRequest from "~/utils/authorizeRequest";
import { parseIsoDateParam } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Composite",
		],
		summary: "Get a day's entries, goal statuses, and overall percentage in one call",
		description: "The entries and goal durations follow your Entry Day Ownership setting: an entry crossing midnight belongs to the day it ends (`end_time`) or starts (`start_time`), or each day gets its own part (`split_time`, with `owned_start_time`/`owned_end_time` clamped to the day; `start_time`/`end_time` stay the stored times). For today, the goal statuses and the percentage also count the running timer as the entry it becomes if stopped now, filed by the same setting; it is not in `entries` until it is stopped. Returns `null` when `date` is missing or not a valid `yyyy-MM-dd` date.",
		parameters: [
			{
				name: "date",
				in: "query",
				required: true,
				description: "ISO date yyyy-MM-dd",
				schema: {
					type: "string",
					format: "date",
				},
			},
		],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: [
							"object",
							"null",
						],
						oneOf: [
								{
									type: "object",
									properties: {
										entries: {
											type: "array",
											items: {
												type: "object",
												properties: {
													id: {
														type: "integer",
													},
													start_time: {
														type: "integer",
														description: "Unix timestamp (seconds)",
													},
													end_time: {
														type: "integer",
														description: "Unix timestamp (seconds)",
													},
													owned_start_time: {
														type: "integer",
														description: "Unix timestamp (seconds). The start of the part of the entry this day counts; equals `start_time` unless your Entry Day Ownership is `split_time` and the entry began the day before.",
													},
													owned_end_time: {
														type: "integer",
														description: "Unix timestamp (seconds). The end of the part of the entry this day counts; equals `end_time` unless your Entry Day Ownership is `split_time` and the entry runs past midnight.",
													},
													description: {
														type: [
															"string",
															"null",
														],
													},
													time_bucket_id: {
														type: [
															"integer",
															"null",
														],
													},
													time_bucket_name: {
														type: [
															"string",
															"null",
														],
													},
													time_bucket_code: {
														type: [
															"string",
															"null",
														],
													},
													time_bucket_color: {
														type: [
															"string",
															"null",
														],
													},
													formatted_duration: {
														type: [
															"string",
															"null",
														],
													},
													tag_ids: {
														type: "array",
														items: {
															type: "integer",
														},
														description: "May be absent",
													},
												},
											},
										},
										goalStatuses: {
											type: "array",
											items: {
												$ref: "#/components/schemas/GoalStatus",
											},
										},
										dayPercentage: {
											type: "number",
										},
									},
								},
								{
									type: "null",
								},
							],
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const date = parseIsoDateParam(getQuery(event).date);
	if (date == null) {
		return null;
	}

	const compositeService = resolve(event, "compositeService");

	return await compositeService.getDayComposite(user.id, date);
});
