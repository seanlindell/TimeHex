import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goal Overrides",
		],
		summary: "Create a goal override",
		description: "Fails if an override already exists for the goal on that day. On failure, `ResponseObject` holds a user-facing reason. The affected day's cached record is refreshed.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"timeGoalId",
							"date",
							"minimum",
							"maximum",
							"reason",
						],
						properties: {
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
	const { timeGoalId, date, minimum, maximum, reason } = await readBody(event);

	const goalOverrideService = event.context.container.resolve("goalOverrideService");

	const result = await goalOverrideService.createOverride(user.id, {
		timeGoalId: Number(timeGoalId),
		date: String(date),
		minimum: minimum == null ? null : Number(minimum),
		maximum: maximum == null ? null : Number(maximum),
		reason: String(reason ?? ""),
	});

	// ResponseObject carries the user-facing rejection reason (null on success).
	return new ActionResult<string | null>(
		result.success,
		result.success ? "Goal override created" : "Could not create goal override",
		result.error,
	);
});
