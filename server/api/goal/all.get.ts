import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Get all active goals",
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
									Name: {
										type: "string",
									},
									Code: {
										type: "string",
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
									Weight: {
										type: "string",
										description: "A decimal number, as a string",
									},
									Hash: {
										type: [
											"string",
											"null",
										],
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

	const goalService = event.context.container.resolve("goalService");

	return await goalService.getActiveGoals(user.id);
});
