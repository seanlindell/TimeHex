import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parseBoundedString, parsePositiveInt32 } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Add a tag to the current flow",
		description: "Identify the tag by `tagId` or a unique `code`. If several tags share a code, use `tagId`. Fails if no flow is running or the tag isn't found; a no-op if the tag is already on the flow.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							tagId: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
								description: "Required if code is omitted",
							},
							code: {
								type: "string",
								description: "Tag code (1-255 characters); required if tagId is omitted",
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
		return new ActionResult<null>(false, "Could not add tag to flow", null);
	}
	const { tagId, code } = body;

	const parsedTagId = tagId == null ? undefined : parsePositiveInt32(tagId);
	const parsedCode = code == null ? undefined : parseBoundedString(code, { minLength: 1 });
	if (
		(parsedTagId == null && parsedCode == null)
		|| (tagId != null && parsedTagId == null)
		|| (code != null && parsedCode == null)
	) {
		return new ActionResult<null>(false, "Could not add tag to flow", null);
	}

	const flowService = resolve(event, "flowService");

	const success = await flowService.addTagToCurrentFlow(user.id, {
		tagId: parsedTagId ?? undefined,
		code: parsedCode ?? undefined,
	});

	return new ActionResult<null>(
		success,
		success ? "Tag added to flow" : "Could not add tag to flow",
		null,
	);
});
