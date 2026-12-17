import authorizeRequest from "~/utils/authorizeRequest";
import { parsePositiveInt32Param } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Goals",
		],
		summary: "Get a single goal by ID (with its bucket IDs)",
		description: "Returns `null` when the goal does not exist or is not yours.",
		parameters: [
			{
				name: "id",
				in: "path",
				required: true,
				description: "Goal ID",
				schema: {
					type: "integer",
					minimum: 1,
					maximum: 2147483647,
				},
			},
		],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: [
							"object",
							"null",
						],
						oneOf: [
								{
									type: "object",
									properties: {
										Id: {
											type: "integer",
										},
										Name: {
											type: "string",
										},
										Code: {
											type: "string",
										},
										Weight: {
											type: "number",
										},
										Color: {
											type: "string",
										},
										UserId: {
											type: "integer",
										},
										Favorite: {
											type: "boolean",
										},
										Buckets: {
											type: "array",
											items: {
												type: "integer",
											},
											description: "Bucket IDs",
										},
									},
								},
								{
									type: "null",
								},
							],
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const goalId = parsePositiveInt32Param(event.context.params?.id);
	if (goalId == null) {
		return null;
	}

	const goalService = resolve(event, "goalService");

	return await goalService.getGoalById(goalId, user.id);
});
