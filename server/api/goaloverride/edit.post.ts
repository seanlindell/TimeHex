import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goal Overrides",
		],
		summary: "Edit a goal override",
		description: "Replaces the override's values. The affected day's cached record is refreshed (both days when the date changes). On failure, `ResponseObject` holds a user-facing reason.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"id",
							"timeGoalId",
							"date",
							"minimum",
							"maximum",
							"reason",
						],
						properties: {
							id: {
								type: "integer",
							},
							timeGoalId: {
								type: "integer",
							},
							date: {
								type: "string",
								description: "ISO date yyyy-MM-dd",
							},
							minimum: {
								type: [
									"integer",
									"null",
								],
								description: "Seconds",
							},
							maximum: {
								type: [
									"integer",
									"null",
								],
								description: "Seconds",
							},
							reason: {
								type: "string",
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
	const { id, timeGoalId, date, minimum, maximum, reason } = await readBody(event);

	const goalOverrideService = event.context.container.resolve("goalOverrideService");

	const result = await goalOverrideService.updateOverride(user.id, Number(id), {
		timeGoalId: Number(timeGoalId),
		date: String(date),
		minimum: minimum == null ? null : Number(minimum),
		maximum: maximum == null ? null : Number(maximum),
		reason: String(reason ?? ""),
	});

	// ResponseObject carries the user-facing rejection reason (null on success).
	return new ActionResult<string | null>(
		result.success,
		result.success ? "Goal override updated" : "Could not update goal override",
		result.error,
	);
});
