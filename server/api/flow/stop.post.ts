import { authorizeRequestDetailed } from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readOptionalJsonObject } from "~~/server/utils/readJsonObject";
import { parseSafeInteger } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Stop the current flow",
		description: "Saves the flow as a completed entry, ending now or at `endTime`. The request body is optional.\n\nReturns `Success: false` when `endTime` is not after the flow's start or is later than now, or when there was no flow left to stop — including when a request arriving at the same moment stopped it first, so a retried or double-tapped stop cannot bank the same time twice.",
		requestBody: {
			required: false,
			content: {
				"application/json": {
					schema: {
						type: "object",
						properties: {
							expectedStartTime: {
								type: "integer",
								description: "Optional guard for a client that chose to stop from the timer it last read: the `StartTime` of the timer it expects to be running. If the account's timer does not match, nothing changes and `Success` is false. Omit it to stop whatever is running.",
							},
							endTime: {
								type: "integer",
								description: "Optional end for a timer left running, in whole epoch seconds: the entry is saved up to this instant and the time after it is discarded. It must be after the flow's start and no later than now. Omit it to stop now. Send `expectedStartTime` with it, so a time chosen for one timer is refused once a timer with a different start is running. The check compares start times only: a replacement started at the same second still matches.",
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

	// The body is optional: older clients post none.
	const body = await readOptionalJsonObject(event);
	if (body == null) {
		return new ActionResult<null>(false, "Request body must be a JSON object", null);
	}

	const expectedStartTime = body.expectedStartTime === undefined
		? undefined
		: body.expectedStartTime === null
			? null
			: parseSafeInteger(body.expectedStartTime);
	const endTime = body.endTime === undefined
		? undefined
		: body.endTime === null
			? null
			: parseSafeInteger(body.endTime);

	const refusal = body.endTime != null
		? "The timer wasn't stopped: it changed, or the end time isn't between its start and now"
		: "No flows found";

	if (
		(body.expectedStartTime !== undefined && body.expectedStartTime !== null && expectedStartTime == null)
		|| (body.endTime !== undefined && body.endTime !== null && endTime == null)
	) {
		return new ActionResult<null>(false, refusal, null);
	}

	const flowService = resolve(event, "flowService");

	const success = await flowService.stopFlow(user.id, { expectedStartTime, endTime }, { apiKeyId });

	return new ActionResult<null>(
		success,
		success ? "Stop flow success" : refusal,
		null,
	);
});
