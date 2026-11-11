import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Composite",
		],
		summary: "Get today's overall goal-completion percentage sampled minute-by-minute from the start of the day to now (in the user's timezone)",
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
										description: "\"HH:mm\" in the user's timezone",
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

  const percentageService = event.context.container.resolve("percentageService");

  return await percentageService.getTodayGoalCompletionSeries(user.id);
});
