import authorizeRequest from "~/utils/authorizeRequest";
import { parsePositiveInt32Param } from "~~/shared/utils/inputValidation";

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
					minimum: 1,
					maximum: 2147483647,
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

	const goalId = parsePositiveInt32Param(event.context.params?.id);
	if (goalId == null) {
		return [];
	}

	const goalService = resolve(event, "goalService");

	return await goalService.getGoalRanges(goalId, user.id);
});
