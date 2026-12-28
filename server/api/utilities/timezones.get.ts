defineRouteMeta({
	openAPI: {
		summary: "List the timezones an account can use",
		security: [],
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
								],
								properties: {
									Id: {
										type: "integer",
									},
									Name: {
										type: "string",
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
	const timezoneService = resolve(event, "timezoneService");

	return await timezoneService.getAllTimezones();
});
