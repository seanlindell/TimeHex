import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { entryIntervalProblem, quickEntryIntervalProblem } from "~~/shared/utils/entryBounds";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import {
	parseOptionalBoundedString,
	parsePositiveInt32,
	parsePositiveInt32Array,
	parseSafeInteger,
} from "~~/shared/utils/inputValidation";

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
								minimum: 1,
								maximum: 2147483647,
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
								description: "At most 255 characters",
							},
							newTags: {
								type: "array",
								items: {
									type: "integer",
									minimum: 1,
									maximum: 2147483647,
								},
								description: "Tag IDs (at most 100)",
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
	const body = await readJsonObject(event);
	if (body == null) {
		return new ActionResult<number | null>(false, "Could not create entry", null);
	}
	const { timeBucketId, startTime, endTime, description, newTags } = body;
	const quickEntry = body.quickEntry === true;

	const parsedBucketId = parsePositiveInt32(timeBucketId);
	const parsedStartTime = parseSafeInteger(startTime);
	const parsedEndTime = parseSafeInteger(endTime);
	const parsedDescription = parseOptionalBoundedString(description);
	const parsedTags = newTags == null ? [] : parsePositiveInt32Array(newTags);

	if (parsedStartTime == null || parsedEndTime == null) {
		return new ActionResult<number | null>(false, "Start and end must be whole Unix seconds", null);
	}

	// The service refuses these too; checking here first says which bound, as
	// the entry form does, instead of the generic refusal below.
	const validateInterval = quickEntry ? quickEntryIntervalProblem : entryIntervalProblem;
	const problem = validateInterval(parsedStartTime, parsedEndTime, Math.floor(Date.now() / 1000));
	if (problem != null) return new ActionResult<number | null>(false, problem, null);

	if (parsedBucketId == null || !parsedDescription.ok || parsedTags == null) {
		return new ActionResult<number | null>(false, "Could not create entry", null);
	}

	const entryService = resolve(event, "entryService");

	const newEntryId = await entryService.createEntry(user.id, {
		timeBucketId: parsedBucketId,
		startTime: parsedStartTime,
		endTime: parsedEndTime,
		description: parsedDescription.value,
		newTags: parsedTags,
		quickEntry,
	});

	return new ActionResult<number | null>(
		newEntryId != null,
		newEntryId != null ? (quickEntry ? "Entry saved" : "Entry created") : "Could not create entry",
		newEntryId,
	);
});
