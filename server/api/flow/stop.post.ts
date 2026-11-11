import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Stop the current flow",
		description: "Saves the flow as a completed entry. No request body needed.\n\nReturns `Success: false` when there was no flow left to stop — including when a request arriving at the same moment stopped it first, so a retried or double-tapped stop cannot bank the same time twice.",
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

	const flowService = event.context.container.resolve("flowService");

	const success = await flowService.stopFlow(user.id);

	return new ActionResult<null>(
		success,
		success ? "Stop flow success" : "No flows found",
		null,
	);
});
