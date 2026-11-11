import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Split the current flow at a point in time",
		description: "Saves the portion before the split as a completed entry, then continues the flow from the split point. Provide either `splitTimestamp` or `splitTimeAgo`, not both.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							splitTimestamp: {
								type: "integer",
								description: "Unix timestamp to split at (seconds); must fall after the flow start and not in the future",
							},
							splitTimeAgo: {
								type: "integer",
								description: "Seconds ago to split at (alternative to splitTimestamp)",
							},
							timeBucketId: {
								type: "integer",
								description: "New bucket for continuing flow; defaults to current",
							},
							code: {
								type: "string",
								description: "Alternative to timeBucketId",
							},
							description: {
								type: "string",
								description: "Description for the continuing flow",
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
	const { timeBucketId, splitTimestamp, splitTimeAgo, description, code } = await readBody(event);

	const flowService = event.context.container.resolve("flowService");

	const success = await flowService.splitFlow(user.id, { timeBucketId, splitTimestamp, splitTimeAgo, description, code });

	return new ActionResult<null>(
		success,
		success ? "Flow split" : "Could not split flow",
		null,
	);
});
