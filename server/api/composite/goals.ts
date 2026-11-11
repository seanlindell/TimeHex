import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Composite",
		],
		summary: "Get today's per-goal statuses (in the user's timezone)",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "array",
							items: {
								$ref: "#/components/schemas/GoalStatus",
							},
						},
					},
				},
			},
		},
		$global: {
			components: {
				schemas: {
					GoalStatus: {
						type: "object",
						properties: {
							goalId: {
								type: "integer",
							},
							name: {
								type: "string",
							},
							code: {
								type: "string",
							},
							color: {
								type: "string",
							},
							min: {
								type: [
									"integer",
									"null",
								],
								description: "Seconds",
							},
							max: {
								type: [
									"integer",
									"null",
								],
								description: "Seconds",
							},
							status: {
								type: "string",
							},
							complete: {
								type: "boolean",
							},
							duration: {
								type: "integer",
								description: "Seconds",
							},
							formattedDuration: {
								type: "string",
							},
							overrideId: {
								type: [
									"integer",
									"null",
								],
								description: "Set when a goal override applies that day",
							},
							overrideReason: {
								type: [
									"string",
									"null",
								],
							},
							goalAddedUpdated: {
								type: "boolean",
								description: "True on the day the goal was added or updated",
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

  return await percentageService.getTodayGoalStatuses(user.id);
});
