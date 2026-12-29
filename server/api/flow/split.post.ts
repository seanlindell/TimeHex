import { authorizeRequestDetailed } from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import {
	parseBoundedString,
	parseOptionalBoundedString,
	parsePositiveInt32,
	parsePositiveInt32Array,
	parseSafeInteger,
} from "~~/shared/utils/inputValidation";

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
									"Tag IDs for the continuing flow (at most 100); omitted or null keeps existing tags, [] clears them",
							},
							splitTimestamp: {
								type: "integer",
								description:
									"Unix timestamp to split at (seconds); must fall after the flow start and not in the future. Mutually exclusive with splitTimeAgo; sending both is refused.",
							},
							splitTimeAgo: {
								type: "integer",
								minimum: 0,
								description:
									"Seconds ago to split at (alternative to splitTimestamp). Mutually exclusive with splitTimestamp; sending both is refused.",
							},
							timeBucketId: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
								description:
									"New bucket for continuing flow. An archived bucket is allowed only if already assigned to the running timer.",
							},
							code: {
								type: "string",
								description: "Alternative to timeBucketId (at most 255 characters). Prefers an active bucket when a code was reused. An unknown code keeps the current bucket.",
							},
							description: {
								type: "string",
								description: "Description for the continuing flow (at most 255 characters)",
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
	const { user, apiKeyId } = await authorizeRequestDetailed(event);
	const body = await readJsonObject(event);
	if (body == null) {
		return new ActionResult<null>(false, "Could not split flow", null);
	}
	const {
		timeBucketId,
		splitTimestamp,
		splitTimeAgo,
		description,
		code,
		newTags,
		expectedStartTime,
	} = body;

	const parsedBucketId = timeBucketId == null ? undefined : parsePositiveInt32(timeBucketId);
	const parsedCode = code == null ? undefined : parseBoundedString(code);
	const parsedSplitTimestamp = splitTimestamp == null ? undefined : parseSafeInteger(splitTimestamp);
	const parsedSplitTimeAgo = splitTimeAgo == null ? undefined : parseSafeInteger(splitTimeAgo);
	const parsedDescription = parseOptionalBoundedString(description);
	const parsedTags = newTags == null ? undefined : parsePositiveInt32Array(newTags);
	const parsedExpectedStart = expectedStartTime === undefined
		? undefined
		: expectedStartTime === null
			? null
			: parseSafeInteger(expectedStartTime);

	if (
		(timeBucketId != null && parsedBucketId == null)
		|| (code != null && parsedCode == null)
		|| (splitTimestamp != null && splitTimeAgo != null)
		|| (splitTimestamp != null && parsedSplitTimestamp == null)
		|| (splitTimeAgo != null && (parsedSplitTimeAgo == null || parsedSplitTimeAgo < 0))
		|| !parsedDescription.ok
		|| (newTags != null && parsedTags == null)
		|| (expectedStartTime !== undefined && expectedStartTime !== null && parsedExpectedStart == null)
	) {
		return new ActionResult<null>(false, "Could not split flow", null);
	}

	const flowService = resolve(event, "flowService");

	const success = await flowService.splitFlow(user.id, {
		timeBucketId: parsedBucketId ?? undefined,
		splitTimestamp: parsedSplitTimestamp ?? undefined,
		splitTimeAgo: parsedSplitTimeAgo ?? undefined,
		description: parsedDescription.value ?? undefined,
		code: parsedCode ?? undefined,
		newTags: parsedTags ?? undefined,
		expectedStartTime: parsedExpectedStart,
	}, { apiKeyId });

	return new ActionResult<null>(
		success,
		success ? "Flow split" : "Could not split flow",
		null,
	);
});
