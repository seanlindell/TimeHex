import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Create a goal",
		description: "`buckets` is a list of bucket IDs. Each entry in `goalRanges` is a GoalRangeInput.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"name",
							"code",
							"color",
							"weight",
							"favorite",
							"buckets",
							"goalRanges",
						],
						properties: {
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
								description: "Bucket IDs you own",
							},
							goalRanges: {
								type: "array",
								items: {
									$ref: "#/components/schemas/GoalRangeInput",
								},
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
		$global: {
			components: {
				schemas: {
					GoalRangeInput: {
						type: "object",
						required: [
							"Minimum",
							"Maximum",
							"TimeType",
						],
						properties: {
							Minimum: {
								type: [
									"integer",
									"null",
								],
								description: "Whole seconds, 0-604800; null for no minimum",
							},
							Maximum: {
								type: [
									"integer",
									"null",
								],
								description: "Whole seconds, 0-604800; not below Minimum",
							},
							TimeType: {
								$ref: "#/components/schemas/GoalTimeType",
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
	const { name, code, color, weight, favorite, buckets, goalRanges } = await readBody(event);

	const goalService = event.context.container.resolve("goalService");

	const result = await goalService.createGoal(user.id, { name, code, color, weight, favorite, buckets, goalRanges });

	// Message carries the rejection reason: a client that posted a bad weight or
	// range needs to be told which field it was.
	return new ActionResult<null>(
		result.success,
		result.success ? "Goal created" : result.error ?? "Could not create goal",
		null,
	);
});
