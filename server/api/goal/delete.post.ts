import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Delete a goal",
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
	const { id } = await readBody(event);

	const goalService = event.context.container.resolve("goalService");

	const deleted = await goalService.deleteGoal(Number(id), user.id);

	return new ActionResult<null>(
		deleted,
		deleted ? "Goal deleted" : "You are not authorized to edit this goal",
		null,
	);
});
