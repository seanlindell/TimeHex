import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Add a tag to the current flow",
		description: "Identify the tag by `tagId` or `code`. Fails if no flow is running or the tag isn't found; a no-op if the tag is already on the flow.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							tagId: {
								type: "integer",
								description: "Required if code is omitted",
							},
							code: {
								type: "string",
								description: "Tag code; required if tagId is omitted",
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
	const { tagId, code } = await readBody(event);

	const flowService = event.context.container.resolve("flowService");

	const success = await flowService.addTagToCurrentFlow(user.id, { tagId, code });

	return new ActionResult<null>(
		success,
		success ? "Tag added to flow" : "Could not add tag to flow",
		null,
	);
});
