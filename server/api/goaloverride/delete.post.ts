import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goal Overrides",
		],
		summary: "Delete a goal override",
		description: "On failure, `ResponseObject` holds a user-facing reason.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						$ref: "#/components/schemas/IdBody",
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
							type: "object",
							properties: {
								Success: {
									type: "boolean",
									description: "Whether the action happened",
								},
								Message: {
									type: "string",
									description: "Developer-facing feedback",
								},
								ResponseObject: {
									type: [
										"string",
										"null",
									],
									description: "On failure, a user-facing reason",
								},
							},
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id } = await readBody(event);

	const goalOverrideService = event.context.container.resolve("goalOverrideService");

	const result = await goalOverrideService.deleteOverride(Number(id), user.id);

	// ResponseObject carries the user-facing rejection reason (null on success).
	return new ActionResult<string | null>(
		result.success,
		result.success ? "Goal override deleted" : "Could not delete goal override",
		result.error,
	);
});
