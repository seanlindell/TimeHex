import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Edit a goal",
		description: "Replaces the goal's buckets and ranges with the submitted values. Editing ends the current version and creates a new goal with a new ID, so refetch the goal list afterwards. Only the current version can be edited: submitting the ID of a version that has already been replaced is rejected with `Success: false`.\n\nEvery field is required: the edit versions the goal from the body it is given, so an omitted `favorite` would clear the flag rather than keep it, and is refused instead.\n\nAt most one range per `TimeType`. Overrides dated on or after the day of the edit (in the account's time zone) move to the new version, since it is the one that scores those days; earlier overrides stay with the version they were made for.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"id",
							"name",
							"code",
							"color",
							"weight",
							"favorite",
							"buckets",
							"goalRanges",
						],
						properties: {
							id: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
							},
							name: {
								type: "string",
								description: "1-255 characters",
							},
							code: {
								type: "string",
								description: "3-4 letters or digits",
							},
							color: {
								type: "string",
								description: "Hex: #rgb or #rrggbb",
							},
							weight: {
								type: "number",
								description: "Greater than 0, at most 1000",
							},
							favorite: {
								type: "boolean",
							},
							buckets: {
								type: "array",
								items: {
									type: "integer",
								},
								description: "Bucket IDs you own, each at most 2147483647. A bucket listed more than once is stored once. A deleted (archived) bucket is refused unless the goal already links to it.",
							},
							goalRanges: {
								type: "array",
								items: {
									$ref: "#/components/schemas/GoalRangeInput",
								},
								description: "Same shape as goal/create",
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
	const body = await readJsonObject(event);
	const goalId = parsePositiveInt32(body?.id);
	if (body == null || goalId == null) {
		return new ActionResult<null>(false, "Goal not found or not authorized.", null);
	}
	const { name, code, color, weight, favorite, buckets, goalRanges } = body;

	const goalService = resolve(event, "goalService");

	const result = await goalService.updateGoal(user.id, goalId, { name, code, color, weight, favorite, buckets, goalRanges });

	// Message carries the rejection reason: a stale id (the goal was edited
	// elsewhere) needs a different answer than a missing or foreign goal.
	return new ActionResult<null>(
		result.success,
		result.success ? "Goal updated" : result.error ?? "Goal not found or not authorized.",
		null,
	);
});
