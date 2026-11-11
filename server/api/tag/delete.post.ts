import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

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
    const { id } = await readBody(event);

    const tagService = event.context.container.resolve("tagService");

    const deleted = await tagService.deleteTag(Number(id), user.id);

    return new ActionResult<null>(
        deleted,
        deleted ? "Tag deleted" : "Tag not found or not authorized",
        null,
    );
});
