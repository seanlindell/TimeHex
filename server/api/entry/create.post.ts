import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { entryIntervalProblem, quickEntryIntervalProblem } from "~~/shared/utils/entryBounds";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Create an entry manually",
		description: "Creates an entry directly, without a flow. On success the `ResponseObject` is the saved entry's ID.\n\nThe entry must start on or after 2000-01-01T00:00:00Z, end no more than 7 days from now, and last at most 31 days; otherwise `Success` is false.",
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
							quickEntry: {
								type: "boolean",
								description: "When true, the end must be at or before server time. An existing entry with the same bucket, times, description and tag set returns its existing ID.",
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
									description: "The saved entry's ID",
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
	const body = await readBody(event);
	const { timeBucketId, startTime, endTime, description, newTags } = body;
	const quickEntry = body.quickEntry === true;

	const input = {
		timeBucketId: Number(timeBucketId),
		startTime: Number(startTime),
		endTime: Number(endTime),
	};

	// The service refuses these too; checking here first says which bound, as
	// the entry form does, instead of the generic refusal below.
	const validateInterval = quickEntry ? quickEntryIntervalProblem : entryIntervalProblem;
	const problem = validateInterval(input.startTime, input.endTime, Math.floor(Date.now() / 1000));
	if (problem != null) return new ActionResult<number | null>(false, problem, null);

	const entryService = resolve(event, "entryService");

	const newEntryId = await entryService.createEntry(user.id, {
		...input,
		description,
		newTags: newTags ?? [],
		quickEntry,
	});

	return new ActionResult<number | null>(
		newEntryId != null,
		newEntryId != null ? (quickEntry ? "Entry saved" : "Entry created") : "Could not create entry",
		newEntryId,
	);
});
