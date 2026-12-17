import authorizeRequest from "~/utils/authorizeRequest";
import { parsePositiveInt32Param } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Get a single entry by ID",
		description: "Returns `null` when the entry does not exist or is not yours.",
		parameters: [
			{
				name: "id",
				in: "path",
				required: true,
				description: "Entry ID",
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
										StartTime: {
											type: "integer",
											description: "Unix timestamp (seconds)",
										},
										EndTime: {
											type: "integer",
											description: "Unix timestamp (seconds)",
										},
										Description: {
											type: [
												"string",
												"null",
											],
										},
										TimeBucketId: {
											type: [
												"integer",
												"null",
											],
										},
										TagIds: {
											type: "array",
											items: {
												type: "integer",
											},
											description: "Tag IDs",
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

	const entryId = parsePositiveInt32Param(event.context.params?.id);
	if (entryId == null) {
		return null;
	}

	const entryService = resolve(event, "entryService");

	return await entryService.getEntryViewModelById(entryId, user.id);
});
