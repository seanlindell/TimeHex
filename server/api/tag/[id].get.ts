import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Tags",
		],
		summary: "Get a single tag by ID",
		description: "Returns `null` when the tag does not exist or is not yours.",
		parameters: [
			{
				name: "id",
				in: "path",
				required: true,
				description: "Tag ID",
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
									$ref: "#/components/schemas/Tag",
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

    const tagId = Number(event.context.params?.id);
    if (!(tagId > 0)) {
        return null;
    }

    const tagService = event.context.container.resolve("tagService");

    return await tagService.getTagById(tagId, user.id);
});
