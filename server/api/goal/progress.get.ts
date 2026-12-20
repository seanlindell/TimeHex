import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Get today's goal progress",
		description: "Returns all active goals with today's accumulated duration and status, bounded to the current reporting day following your timezone history — entries dated in the future do not count towards it. An entry crossing midnight counts by your Entry Day Ownership setting, as in every report. The running timer counts as the entry it becomes if stopped now, filed by your Entry Day Ownership setting like any entry (all of it under `end_time`, none of it under `start_time` when it started yesterday, today's part under `split_time`), so stopping it does not change the number.",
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
									GoalId: {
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
									Min: {
										type: [
											"integer",
											"null",
										],
										description: "Minimum duration in seconds",
									},
									Max: {
										type: [
											"integer",
											"null",
										],
										description: "Maximum duration in seconds",
									},
									Status: {
										type: "string",
										description: "\"complete\" | \"incomplete\" | \"over\"",
									},
									Duration: {
										type: "integer",
										description: "Total seconds logged today",
									},
									FormattedDuration: {
										type: "string",
									},
									OverrideId: {
										type: [
											"integer",
											"null",
										],
										description: "Set when a goal override applies today",
									},
									OverrideReason: {
										type: [
											"string",
											"null",
										],
									},
									GoalAddedUpdated: {
										type: "boolean",
										description: "True when the goal was added or updated today",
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

	const goalService = resolve(event, "goalService");

	return await goalService.getProgress(user.id);
});
