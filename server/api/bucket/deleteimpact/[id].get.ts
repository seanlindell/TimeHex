import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Buckets",
		],
		summary: "Preview what permanently deleting a soft-deleted bucket would remove",
		description: "Returns `null` unless the bucket is yours and soft-deleted.",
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
									type: "object",
									properties: {
										EntryCount: {
											type: "integer",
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

	const bucketId = Number(event.context.params?.id);
	if (!(bucketId > 0)) {
		return null;
	}

	const bucketService = event.context.container.resolve("bucketService");

	return await bucketService.getDeleteImpact(bucketId, user.id);
});
