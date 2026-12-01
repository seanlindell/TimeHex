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
								description: "Required if code is omitted. An archived bucket is allowed only if already assigned to the running timer.",
							},
							code: {
								type: "string",
								description: "Required if timeBucketId is omitted. Prefers an active bucket when a code was reused.",
							},
							description: {
								type: "string",
							},
							startTime: {
								type: "integer",
								description: "Unix timestamp (seconds); must not be in the future, nor more than 31 days ago. The timer's current start, sent back unchanged, is accepted however long ago it was",
							},
							expectedFlowId: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
								description: "ID of the running segment observed when the adjustment was made, from GET /api/flow/current. If the timer has stopped, switched or split, Success is false. Omit only for legacy clients.",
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
	const { timeBucketId, description, startTime, code, newTags, expectedFlowId } = await readBody(event);

	const flowService = resolve(event, "flowService");

	const success = await flowService.replaceFlow(user.id, { timeBucketId, description, startTime, code, newTags, expectedFlowId });

	return new ActionResult<null>(
		success,
		success ? "Flow updated" : "Could not update flow",
		null,
	);
});
