import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Tags",
		],
		summary: "Edit a tag",
		description: "Omitted fields keep their existing values.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"id",
						],
						properties: {
							id: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
							},
							name: {
								type: "string",
								description: "1-255 characters; omitted keeps the stored value",
							},
							code: {
								type: "string",
								description: "3-4 letters or digits",
							},
							color: {
								type: "string",
								description: "Hex: #rgb or #rrggbb",
							},
						},
					},
				},
			},
		},
		responses: {
			200: {
				description: "An ActionResult; check Success.",
				content: {
					"application/json": {
						schema: {
							$ref: "#/components/schemas/ActionResult",
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    const body = await readJsonObject(event);
    const tagId = parsePositiveInt32(body?.id);
    if (body == null || tagId == null) {
        return new ActionResult<null>(false, "Tag not found or not authorized", null);
    }
    const { name, code, color } = body;

    const tagService = resolve(event, "tagService");

    const result = await tagService.updateTag(tagId, user.id, name, code, color);

    return new ActionResult<null>(
        result.success,
        result.success ? "Tag updated" : result.error ?? "Tag not found or not authorized",
        null,
    );
});
