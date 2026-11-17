import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: ["Flow"],
		summary: "Split the current flow at a point in time",
		description:
			"Saves the portion before the split as a completed entry, then continues the flow from the split point. Provide either `splitTimestamp` or `splitTimeAgo`, not both. Returns Success: false if no flow is running. Omit newTags to keep the current tags; supply a list (including an empty list) to replace only the continuing flow’s tags. The banked entry keeps the original tags.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							newTags: {
								type: "array",
								items: { type: "integer", minimum: 1, maximum: 2147483647 },
								description:
									"Tag IDs for the continuing flow; omitted keeps existing tags, [] clears them",
							},
							splitTimestamp: {
								type: "integer",
								description:
									"Unix timestamp to split at (seconds); must fall after the flow start and not in the future",
							},
							splitTimeAgo: {
								type: "integer",
								description:
									"Seconds ago to split at (alternative to splitTimestamp)",
							},
							timeBucketId: {
								type: "integer",
								description:
									"New bucket for continuing flow; defaults to current",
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
	const {
		timeBucketId,
		splitTimestamp,
		splitTimeAgo,
		description,
		code,
		newTags,
	} = await readBody(event);

	const flowService = resolve(event, "flowService");

	const success = await flowService.splitFlow(user.id, {
		timeBucketId,
		splitTimestamp,
		splitTimeAgo,
		description,
		code,
		newTags,
	});

	return new ActionResult<null>(
		success,
		success ? "Flow split" : "Could not split flow",
		null,
	);
});
