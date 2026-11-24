import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Replace the current flow without saving it",
		description: "Updates the current flow in-place — the previous flow is discarded, not saved as an entry. When `newTags` is provided, all existing flow tags are replaced with it; an empty list clears them, and an omitted field leaves them unchanged.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							timeBucketId: {
								type: "integer",
								description: "Required if code is omitted",
							},
							code: {
								type: "string",
								description: "Bucket code; required if timeBucketId is omitted",
							},
							description: {
								type: "string",
							},
							startTime: {
								type: "integer",
								description: "Unix timestamp (seconds); must not be in the future, nor more than 31 days ago. The timer's current start, sent back unchanged, is accepted however long ago it was",
							},
							newTags: {
								type: "array",
								items: {
									type: "integer",
								},
								description: "Replaces all existing flow tags when provided",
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
	const { timeBucketId, description, startTime, code, newTags } = await readBody(event);

	const flowService = resolve(event, "flowService");

	const success = await flowService.replaceFlow(user.id, { timeBucketId, description, startTime, code, newTags });

	return new ActionResult<null>(
		success,
		success ? "Flow updated" : "Could not update flow",
		null,
	);
});
