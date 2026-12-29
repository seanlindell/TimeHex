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
		tags: [
			"Flow",
		],
		summary: "Replace the current flow without saving it",
		description: "Updates the current flow in-place — the previous flow is discarded, not saved as an entry. Returns `Success: false` when no flow is running. When `newTags` is provided, all existing flow tags are replaced with it; an empty list clears them, and an omitted field leaves them unchanged.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							timeBucketId: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
								description: "Required if code is omitted. An archived bucket is allowed only if already assigned to the running timer.",
							},
							code: {
								type: "string",
								description: "Required if timeBucketId is omitted (1-255 characters). Prefers an active bucket when a code was reused.",
							},
							description: {
								type: "string",
								description: "At most 255 characters",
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
									minimum: 1,
									maximum: 2147483647,
								},
								description: "Replaces all existing flow tags when provided (at most 100; a stored set larger than 100 may be resubmitted unchanged)",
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
		return new ActionResult<null>(false, "Could not update flow", null);
	}
	const { timeBucketId, description, startTime, code, newTags, expectedFlowId } = body;

	const parsedBucketId = timeBucketId == null ? undefined : parsePositiveInt32(timeBucketId);
	const parsedCode = code == null ? undefined : parseBoundedString(code, { minLength: 1 });
	const parsedStartTime = startTime == null ? undefined : parseSafeInteger(startTime);
	const parsedDescription = parseOptionalBoundedString(description);
	// Allow > MAX_TAGS_PER_ENTRY through endpoint parsing so `FlowService` can
	// exempt a legacy flow's stored tag set when resubmitted unchanged.
	const parsedTags = newTags == null ? undefined : parsePositiveInt32Array(newTags, Number.MAX_SAFE_INTEGER);
	const parsedExpectedFlowId = expectedFlowId === undefined ? undefined : parsePositiveInt32(expectedFlowId);

	if (
		(parsedBucketId == null && parsedCode == null)
		|| (timeBucketId != null && parsedBucketId == null)
		|| (code != null && parsedCode == null)
		|| (startTime != null && parsedStartTime == null)
		|| !parsedDescription.ok
		|| (newTags != null && parsedTags == null)
		|| (expectedFlowId !== undefined && parsedExpectedFlowId == null)
	) {
		return new ActionResult<null>(false, "Could not update flow", null);
	}

	const flowService = resolve(event, "flowService");

	const success = await flowService.replaceFlow(user.id, {
		timeBucketId: parsedBucketId ?? undefined,
		description: parsedDescription.value ?? undefined,
		startTime: parsedStartTime ?? undefined,
		code: parsedCode ?? undefined,
		newTags: parsedTags ?? undefined,
		expectedFlowId: parsedExpectedFlowId ?? undefined,
	}, { apiKeyId });

	return new ActionResult<null>(
		success,
		success ? "Flow updated" : "Could not update flow",
		null,
	);
});
