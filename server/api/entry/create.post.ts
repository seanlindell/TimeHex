import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Create an entry manually",
		description: "Creates a completed entry directly, without a flow. On success the `ResponseObject` is the new entry's ID.\n\nThe entry must start on or after 2000-01-01T00:00:00Z, end no more than 7 days from now, and last at most 31 days; otherwise `Success` is false.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"timeBucketId",
							"startTime",
							"endTime",
						],
						properties: {
							timeBucketId: {
								type: "integer",
							},
							startTime: {
								type: "integer",
								description: "Unix timestamp (seconds); must be before endTime",
							},
							endTime: {
								type: "integer",
								description: "Unix timestamp (seconds)",
							},
							description: {
								type: "string",
							},
							newTags: {
								type: "array",
								items: {
									type: "integer",
								},
								description: "Tag IDs",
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
										"integer",
										"null",
									],
									description: "The new entry's ID",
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
	const { timeBucketId, startTime, endTime, description, newTags } = await readBody(event);

	const entryService = resolve(event, "entryService");

	const newEntryId = await entryService.createEntry(user.id, {
		timeBucketId: Number(timeBucketId),
		startTime: Number(startTime),
		endTime: Number(endTime),
		description,
		newTags: newTags ?? [],
	});

	return new ActionResult<number | null>(
		newEntryId != null,
		newEntryId != null ? "Entry created" : "Could not create entry",
		newEntryId,
	);
});
