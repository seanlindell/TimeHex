import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		summary: "Get the account's timezone",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							required: [
								"TimezoneId",
								"TimezoneName",
							],
							properties: {
								TimezoneId: {
									type: "integer",
								},
								TimezoneName: {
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
			204: {
				description: "The account has no timezone set.",
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const settingsService = resolve(event, "settingsService");

	return await settingsService.getUserTimezone(user.id);
});
