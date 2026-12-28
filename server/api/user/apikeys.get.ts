import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		summary: "List the account's API keys",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "array",
							items: {
								type: "object",
								required: [
									"Id",
									"Name",
									"Permission",
									"CreatedAt",
								],
								properties: {
									Id: {
										type: "integer",
									},
									Name: {
										type: "string",
									},
									Permission: {
										type: "string",
										enum: [
											"read_only",
											"edit",
										],
									},
									CreatedAt: {
										type: "integer",
										description: "Unix timestamp",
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

	const apiKeyService = resolve(event, "apiKeyService");

	return await apiKeyService.getApiKeys(user.id);
});
