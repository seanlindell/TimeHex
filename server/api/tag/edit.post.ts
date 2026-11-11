import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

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
    const { id, name, code, color } = await readBody(event);

    const tagService = event.context.container.resolve("tagService");

    const result = await tagService.updateTag(Number(id), user.id, name, code, color);

    return new ActionResult<null>(
        result.success,
        result.success ? "Tag updated" : result.error ?? "Tag not found or not authorized",
        null,
    );
});
