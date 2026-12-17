import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Watch",
		],
		summary: "Get goal completion percentages for the last 7 days",
		description: "The last entry, today, counts the running timer as the entry it becomes if stopped now, filed by your Entry Day Ownership setting, as `GET /api/composite/percentage` does.",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "array",
							items: {
								type: "object",
								properties: {
									date: {
										type: "string",
										description: "e.g. \"03/25\"",
									},
									day: {
										type: "string",
										description: "e.g. \"Tue\"",
									},
									percentage: {
										type: "string",
										description: "e.g. \"84%\"",
									},
								},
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

	const percentageService = resolve(event, "percentageService");

	return await percentageService.getRecentDayPercentages(user.id);
});
