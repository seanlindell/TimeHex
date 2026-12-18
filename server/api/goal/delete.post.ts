import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Delete a goal",
		description: "Ends the goal's active period. Returns `Success: false` when the goal does not exist, has already been deleted or superseded, or belongs to another user.",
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
	if (goalId == null) {
		return new ActionResult<null>(false, "Goal not found or not authorized.", null);
	}

	const goalService = resolve(event, "goalService");

	const result = await goalService.deleteGoal(goalId, user.id);

	return new ActionResult<null>(
		result.success,
		result.success ? "Goal deleted" : result.error ?? "Goal not found or not authorized.",
		null,
	);
});
