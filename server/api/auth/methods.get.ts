import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		summary: "Get the ways the account can sign in",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							required: [
								"Google",
								"Apple",
								"Password",
							],
							properties: {
								Google: {
									type: "boolean",
								},
								Apple: {
									type: "boolean",
								},
								Password: {
									type: "boolean",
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

    const userService = resolve(event, "userService");

    return await userService.getLoginMethods(user.id);
});
