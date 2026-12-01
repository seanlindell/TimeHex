import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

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
								description: "Active bucket ID; required if code is omitted",
							},
							code: {
								type: "string",
								description: "Active bucket code; required if timeBucketId is omitted",
							},
							description: {
								type: "string",
								description: "Defaults to empty string",
							},
							startTime: {
								type: "integer",
								description: "Unix timestamp (seconds); defaults to now. Must not be in the future, nor more than 31 days ago. If a timer is already running, its entry ends here and an explicitly supplied timestamp must be after its start",
							},
							newTags: {
								type: "array",
								items: {
									type: "integer",
								},
								description: "Tag IDs for the new flow",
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
	const user = await authorizeRequest(event);
	const { timeBucketId, description, startTime, code, newTags, expectedStartTime } = await readBody(event);

	const flowService = resolve(event, "flowService");

	const success = await flowService.newFlow(user.id, { timeBucketId, description, startTime, code, newTags, expectedStartTime });

	return new ActionResult<null>(
		success,
		success ? "Flow saved" : "Could not start flow",
		null,
	);
});
