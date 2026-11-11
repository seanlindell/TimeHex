import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Flow",
		],
		summary: "Clear all tags from the current flow",
		description: "Removes every tag from the running flow. Fails if no flow is running. No request body needed.",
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

	const success = await flowService.clearCurrentFlowTags(user.id);

	return new ActionResult<null>(
		success,
		success ? "Flow tags cleared" : "No running flow",
		null,
	);
});
