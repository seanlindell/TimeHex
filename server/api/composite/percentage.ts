import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Composite",
		],
		summary: "Get today's overall goal-completion percentage",
		description: "The running timer counts as the entry it becomes if stopped now, filed by your Entry Day Ownership setting like any entry (all of it under `end_time`, none of it under `start_time` when it started yesterday, today's part under `split_time`), so stopping it does not change the number.",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							properties: {
								percentage: {
									type: "number",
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

  const dayPercentage = await percentageService.getTodayPercentage(user.id);

  return {
    percentage: dayPercentage,
  };
});
