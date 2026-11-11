import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Get all soft-deleted buckets",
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
	},
});

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    const bucketService = event.context.container.resolve("bucketService");

    return await bucketService.getDeletedBuckets(user.id);
});
