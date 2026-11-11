import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goal Overrides",
		],
		summary: "Get a single goal override by ID",
		description: "Returns `null` when the override does not exist or is not yours.",
		parameters: [
			{
				name: "id",
				in: "path",
				required: true,
				description: "Goal override ID",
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
							type: [
							"object",
							"null",
						],
						oneOf: [
								{
									type: "object",
									properties: {
										Id: {
											type: "integer",
										},
										TimeGoalId: {
											type: "integer",
										},
										Date: {
											type: "string",
											description: "ISO date yyyy-MM-dd",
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
										Reason: {
											type: "string",
										},
									},
								},
								{
									type: "null",
								},
							],
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const overrideId = Number(event.context.params?.id);
	if (!(overrideId > 0)) {
		return null;
	}

	const goalOverrideService = event.context.container.resolve("goalOverrideService");

	return await goalOverrideService.getOverrideById(overrideId, user.id);
});
