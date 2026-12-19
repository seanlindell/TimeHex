import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Composite",
		],
		summary: "Get today's per-goal statuses (following your timezone history)",
		description: "The running timer counts as the entry it becomes if stopped now, filed by your Entry Day Ownership setting like any entry (all of it under `end_time`, none of it under `start_time` when it started yesterday, today's part under `split_time`), so stopping it does not change the number.",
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

  const percentageService = resolve(event, "percentageService");

  return await percentageService.getTodayGoalStatuses(user.id);
});
