import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Get today's completed entries",
		description: "Bounded to the current day in your timezone setting — entries dated in the future are not included. Which end of an entry decides the day comes from your entry-split setting: `end_time` and `start_time` match on that end, while `split_time` returns anything overlapping today with its `StartTime`/`EndTime` clamped to the day. Does not include the running flow.",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "array",
							items: {
								$ref: "#/components/schemas/EntryView",
							},
						},
					},
				},
			},
		},
		$global: {
			components: {
				schemas: {
					EntryView: {
						type: "object",
						properties: {
							Id: {
								type: "integer",
							},
							StartTime: {
								type: "integer",
								description: "Unix timestamp (seconds)",
							},
							EndTime: {
								type: "integer",
								description: "Unix timestamp (seconds)",
							},
							Description: {
								type: [
									"string",
									"null",
								],
							},
							TimeBucketId: {
								type: [
									"integer",
									"null",
								],
							},
							TimeBucketName: {
								type: [
									"string",
									"null",
								],
							},
							TimeBucketCode: {
								type: [
									"string",
									"null",
								],
							},
							TimeBucketColor: {
								type: [
									"string",
									"null",
								],
							},
							Tags: {
								type: "array",
								items: {
									type: "object",
									properties: {
										Id: {
											type: "integer",
										},
										Name: {
											type: "string",
										},
										Code: {
											type: "string",
										},
										Color: {
											type: "string",
										},
									},
								},
								description: "Tags attached to the entry",
							},
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const entryService = event.context.container.resolve("entryService");

	return await entryService.getTodayEntries(user.id);
});
