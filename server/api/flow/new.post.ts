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
		summary: "Start a new flow",
		description: "If a flow is already running, it is saved as a completed entry before the new one starts. Provide either `timeBucketId` or `code`.\n\nAn account has at most one flow. If two starts arrive at the same moment only one takes effect; the other returns `Success: false` rather than creating a second, unreachable flow.",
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
								description: "Active bucket ID; required if code is omitted",
							},
							code: {
								type: "string",
								description: "Active bucket code (1-255 characters); required if timeBucketId is omitted",
							},
							description: {
								type: "string",
								description: "At most 255 characters; defaults to empty string",
							},
							startTime: {
								type: "integer",
								description: "Unix timestamp (seconds); defaults to now. Must not be in the future, nor more than 31 days ago. If a timer is already running, its entry ends here and an explicitly supplied timestamp must be after its start",
							},
							newTags: {
								type: "array",
								items: {
									type: "integer",
									minimum: 1,
									maximum: 2147483647,
								},
								description: "Tag IDs for the new flow (at most 100)",
							},
							expectedStartTime: {
								type: [
									"integer",
									"null",
								],
								description: "Optional guard for a client that chose this action from the timer it last read: the `StartTime` of the timer it expects to be running, or `null` when it expects none. If the account's timer does not match, nothing changes and `Success` is false. Omit it to skip the check.",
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
		return new ActionResult<null>(false, "Could not start flow", null);
	}
	const { timeBucketId, description, startTime, code, newTags, expectedStartTime } = body;

	const parsedBucketId = timeBucketId == null ? undefined : parsePositiveInt32(timeBucketId);
	const parsedCode = code == null ? undefined : parseBoundedString(code, { minLength: 1 });
	const parsedStartTime = startTime == null ? undefined : parseSafeInteger(startTime);
	const parsedDescription = parseOptionalBoundedString(description);
	const parsedTags = newTags == null ? undefined : parsePositiveInt32Array(newTags);
	const parsedExpectedStart = expectedStartTime === undefined
		? undefined
		: expectedStartTime === null
			? null
			: parseSafeInteger(expectedStartTime);

	if (
		(parsedBucketId == null && parsedCode == null)
		|| (timeBucketId != null && parsedBucketId == null)
		|| (code != null && parsedCode == null)
		|| (startTime != null && parsedStartTime == null)
		|| !parsedDescription.ok
		|| (newTags != null && parsedTags == null)
		|| (expectedStartTime !== undefined && expectedStartTime !== null && parsedExpectedStart == null)
	) {
		return new ActionResult<null>(false, "Could not start flow", null);
	}

	const flowService = resolve(event, "flowService");

	const success = await flowService.newFlow(user.id, {
		timeBucketId: parsedBucketId ?? undefined,
		description: parsedDescription.value ?? undefined,
		startTime: parsedStartTime ?? undefined,
		code: parsedCode ?? undefined,
		newTags: parsedTags ?? undefined,
		expectedStartTime: parsedExpectedStart,
	}, { apiKeyId });

	return new ActionResult<null>(
		success,
		success ? "Flow saved" : "Could not start flow",
		null,
	);
});
