import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Tags",
		],
		summary: "Delete a tag",
		description: "Removes the tag from all entries and flows before deleting.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						$ref: "#/components/schemas/IdBody",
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
    if (tagId == null) {
        return new ActionResult<null>(false, "Tag not found or not authorized", null);
    }

    const tagService = resolve(event, "tagService");

    const deleted = await tagService.deleteTag(tagId, user.id);

    return new ActionResult<null>(
        deleted,
        deleted ? "Tag deleted" : "Tag not found or not authorized",
        null,
    );
});
