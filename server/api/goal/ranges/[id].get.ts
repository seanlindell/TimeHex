import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Get the ranges for a goal",
		parameters: [
			{
				name: "id",
				in: "path",
				required: true,
				description: "Goal ID",
				schema: {
					type: "integer",
				},
			},
		],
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
									Id: {
										type: "integer",
									},
									TimeGoalId: {
										type: "integer",
									},
									Minimum: {
										type: [
											"integer",
											"null",
										],
										description: "Minimum duration in seconds",
									},
									Maximum: {
										type: [
											"integer",
											"null",
										],
										description: "Maximum duration in seconds",
									},
									TimeType: {
										$ref: "#/components/schemas/GoalTimeType",
									},
								},
							},
						},
					},
				},
			},
		},
		$global: {
			components: {
				schemas: {
					GoalTimeType: {
						type: "string",
						enum: [
							"all_days",
							"monday",
							"tuesday",
							"wednesday",
							"thursday",
							"friday",
							"saturday",
							"sunday",
							"weekdays",
							"weekends",
						],
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const goalId = Number(event.context.params?.id);
	if (!(goalId > 0)) {
		return [];
	}

	const goalService = event.context.container.resolve("goalService");

	return await goalService.getGoalRanges(goalId, user.id);
});
