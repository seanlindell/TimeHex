import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Get a single bucket by ID",
		description: "Returns `null` when the bucket does not exist or is not yours.",
		parameters: [
			{
				name: "id",
				in: "path",
				required: true,
				description: "Bucket ID",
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
									$ref: "#/components/schemas/Bucket",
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

	const bucketId = Number(event.context.params?.id);
	if (!(bucketId > 0)) {
		return null;
	}

	const bucketService = event.context.container.resolve("bucketService");

	return await bucketService.getBucketById(bucketId, user.id);
});
