import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Composite",
		],
		summary: "Get today's overall goal-completion percentage sampled minute-by-minute from the start of the day to now (following your timezone history)",
		description: "The running timer counts as the entry it becomes if stopped now, filed by your Entry Day Ownership setting like any entry (all of it under `end_time`, none of it under `start_time` when it started yesterday, today's part under `split_time`), so stopping it does not change the number. Under `end_time` a timer started before midnight counts from its real start, as its entry will.",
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
									Time: {
										type: "string",
										description: "\"HH:mm\" in the timezone in effect at that moment",
									},
									Completion: {
										type: "number",
										description: "Overall goal-completion %",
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

  return await percentageService.getTodayGoalCompletionSeries(user.id);
});
