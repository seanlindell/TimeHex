import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Stop the current flow",
		description: "Saves the flow as a completed entry. The request body is optional.\n\nReturns `Success: false` when there was no flow left to stop — including when a request arriving at the same moment stopped it first, so a retried or double-tapped stop cannot bank the same time twice.",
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

	// The body is optional: older clients post none.
	const body: { expectedStartTime?: number | null } | undefined = await readBody(event);

	const flowService = resolve(event, "flowService");

	const success = await flowService.stopFlow(user.id, { expectedStartTime: body?.expectedStartTime });

	return new ActionResult<null>(
		success,
		success ? "Stop flow success" : "No flows found",
		null,
	);
});
