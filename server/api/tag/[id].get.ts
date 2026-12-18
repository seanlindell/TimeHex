import authorizeRequest from "~/utils/authorizeRequest";
import { parsePositiveInt32Param } from "~~/shared/utils/inputValidation";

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
					minimum: 1,
					maximum: 2147483647,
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

    const tagId = parsePositiveInt32Param(event.context.params?.id);
    if (tagId == null) {
        return null;
    }

    const tagService = resolve(event, "tagService");

    return await tagService.getTagById(tagId, user.id);
});
