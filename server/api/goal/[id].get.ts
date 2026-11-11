import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Get a single goal by ID (with its bucket IDs)",
		description: "Returns `null` when the goal does not exist or is not yours.",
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
										Name: {
											type: "string",
										},
										Code: {
											type: "string",
										},
										Weight: {
											type: "number",
										},
										Color: {
											type: "string",
										},
										UserId: {
											type: "integer",
										},
										Favorite: {
											type: "boolean",
										},
										Buckets: {
											type: "array",
											items: {
												type: "integer",
											},
											description: "Bucket IDs",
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

	const goalId = Number(event.context.params?.id);
	if (!(goalId > 0)) {
		return null;
	}

	const goalService = event.context.container.resolve("goalService");

	return await goalService.getGoalById(goalId, user.id);
});
