import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Composite",
		],
		summary: "Get today's overall goal-completion percentage",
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

  const percentageService = event.context.container.resolve("percentageService");

  const dayPercentage = await percentageService.getTodayPercentage(user.id);

  return {
    percentage: dayPercentage,
  };
});
