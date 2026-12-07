import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: ["Flow"],
		summary: "Split the current flow at a point in time",
		description:
			"Saves the portion before the split as a completed entry, then continues the flow from the split point. Provide either `splitTimestamp` or `splitTimeAgo`, not both. Returns Success: false if no flow is running. Omit newTags (or send null) to keep the current tags; supply a list (including an empty list) to replace only the continuing flow’s tags. The banked entry keeps the original tags.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							newTags: {
								type: [
									"array",
									"null",
								],
								items: { type: "integer", minimum: 1, maximum: 2147483647 },
								description:
									"Tag IDs for the continuing flow; omitted or null keeps existing tags, [] clears them",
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
									"New bucket for continuing flow. An archived bucket is allowed only if already assigned to the running timer.",
							},
							code: {
								type: "string",
								description: "Alternative to timeBucketId. Prefers an active bucket when a code was reused. An unknown code keeps the current bucket.",
							},
							description: {
								type: "string",
								description: "Description for the continuing flow",
							},
							expectedStartTime: {
								type: "integer",
								description: "Optional guard for a client that chose this split from the timer it last read: the `StartTime` of the timer it expects to be running. If the account's timer does not match, nothing changes and `Success` is false. Omit it to skip the check.",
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
		expectedStartTime,
	} = await readBody(event);

	const flowService = resolve(event, "flowService");

	const success = await flowService.splitFlow(user.id, {
		timeBucketId,
		splitTimestamp,
		splitTimeAgo,
		description,
		code,
		newTags,
		expectedStartTime,
	});

	return new ActionResult<null>(
		success,
		success ? "Flow split" : "Could not split flow",
		null,
	);
});
