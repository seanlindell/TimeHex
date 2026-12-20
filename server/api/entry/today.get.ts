import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Get today's completed entries",
		description: "Bounded to the current reporting day following your timezone history — entries dated in the future are not included. Which entries belong to today comes from your Entry Day Ownership setting: `end_time` and `start_time` match on that end, while `split_time` returns anything overlapping today. `StartTime`/`EndTime` are always the stored times; `OwnedStartTime`/`OwnedEndTime` are the part today counts, clamped to the day under `split_time`. Does not include the running flow.",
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
							OwnedStartTime: {
								type: "integer",
								description: "Unix timestamp (seconds). The start of the part of the entry the requested day or range counts under your Entry Day Ownership setting, for display and totals. Equals `StartTime` unless the setting is `split_time` and the entry began before the range; send `StartTime`, never this, when editing.",
							},
							OwnedEndTime: {
								type: "integer",
								description: "Unix timestamp (seconds). The end of the part of the entry the requested day or range counts, as for `OwnedStartTime`. Equals `EndTime` unless the setting is `split_time` and the entry runs past the range.",
							},
							OwnedStartZone: {
								type: "string",
								description: "Account IANA zone at OwnedStartTime for today's list or a date-based summary.",
							},
							OwnedEndZone: {
								type: "string",
								description: "Account IANA zone just before the exclusive OwnedEndTime for today's list or a date-based summary.",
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

	const entryService = resolve(event, "entryService");

	return await entryService.getTodayEntries(user.id);
});
