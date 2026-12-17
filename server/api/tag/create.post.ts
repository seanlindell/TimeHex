import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";

defineRouteMeta({
	openAPI: {
		tags: [
			"Tags",
		],
		summary: "Create a tag",
		description: "On a rejected value, `Message` says which field was wrong.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"name",
							"code",
							"color",
						],
						properties: {
							name: {
								type: "string",
								description: "1-255 characters",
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
    if (body == null) {
        return new ActionResult<null>(false, "Request body must be a JSON object", null);
    }
    const { name, code, color } = body;

    const tagService = resolve(event, "tagService");

    const result = await tagService.createTag(user.id, name, code, color);

    // Message carries the rejection reason: a client that posted a bad code or
    // color needs to be told which field it was.
    return new ActionResult<null>(
        result.success,
        result.success ? "Tag created" : result.error ?? "Tag not created",
        null,
    );
});
