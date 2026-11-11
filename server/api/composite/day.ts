import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Composite",
		],
		summary: "Get a day's entries, goal statuses, and overall percentage in one call",
		description: "Returns `null` when `date` is missing.",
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

	const { date } = getQuery(event) as { date: string };

	if (date == undefined) {
		return null;
	}

	const compositeService = event.context.container.resolve("compositeService");

	return await compositeService.getDayComposite(user.id, date);
});
