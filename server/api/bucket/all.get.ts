import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Get all active buckets",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "array",
							items: {
								$ref: "#/components/schemas/Bucket",
							},
						},
					},
				},
			},
		},
		$global: {
			components: {
				schemas: {
					Bucket: {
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
							Deleted: {
								type: "boolean",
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

	const bucketService = event.context.container.resolve("bucketService");

	return await bucketService.getActiveBuckets(user.id);
});
