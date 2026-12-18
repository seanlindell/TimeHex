import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { EditEntryExpectation } from "~/utils/server/services/interfaces/IEntryService";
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
		summary: "Edit an entry",
		description: "Omitted fields keep their existing values, `newTags` included: sent, it replaces all existing tags on the entry.\n\nTo keep an edit from undoing a change made on another device since the entry was read, send what was read for each field the edit changes as `expectedDescription`, `expectedTimeBucketId`, `expectedStartTime`, `expectedEndTime` or `expectedTags`. When a stored value no longer matches, nothing is written and the answer is `Success: false` with a message to reload. Fields sent without an expected value are written over whatever is stored.\n\nAn edit that moves the entry is held to the same bounds as creating one: start on or after 2000-01-01T00:00:00Z, end no more than 7 days from now, last at most 31 days. An entry already longer than 31 days (a timer left running is banked whole) may still be moved or shortened, but not lengthened.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"id",
						],
						properties: {
							id: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
							},
							description: {
								type: "string",
								description: "At most 255 characters",
							},
							timeBucketId: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
							},
							startTime: {
								type: "integer",
								description: "Unix timestamp (seconds); the resulting start must stay before the resulting end",
							},
							endTime: {
								type: "integer",
								description: "Unix timestamp (seconds)",
							},
							newTags: {
								type: "array",
								items: {
									type: "integer",
									minimum: 1,
									maximum: 2147483647,
								},
								description: "Tag IDs (at most 100; a stored set larger than 100 may be resubmitted unchanged); replaces all existing tags. Omit to keep them.",
							},
							expectedDescription: {
								type: "string",
								description: "The description as read; an empty string matches an entry with none",
							},
							expectedTimeBucketId: {
								type: "integer",
							},
							expectedStartTime: {
								type: "integer",
							},
							expectedEndTime: {
								type: "integer",
							},
							expectedTags: {
								type: "array",
								items: {
									type: "integer",
								},
								description: "The tag IDs as read, in any order",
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

const CONFLICT_MESSAGE = "This entry was changed on another device since you opened it. Reload it to see the change, then edit again.";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const body = await readJsonObject(event);
	if (body == null) {
		return new ActionResult<null>(false, "Could not update entry", null);
	}
	const { id, description, timeBucketId, startTime, endTime, newTags } = body;

	const entryId = parsePositiveInt32(id);
	const parsedBucketId = timeBucketId == null ? undefined : parsePositiveInt32(timeBucketId);
	const parsedStartTime = startTime == null ? undefined : parseSafeInteger(startTime);
	const parsedEndTime = endTime == null ? undefined : parseSafeInteger(endTime);
	const parsedDescription = parseOptionalBoundedString(description);
	// Allow > MAX_TAGS_PER_ENTRY through endpoint parsing so `EntryService` can
	// exempt a legacy entry's stored tag set when resubmitted unchanged.
	const parsedNewTags = newTags === undefined ? undefined : parsePositiveInt32Array(newTags, Number.MAX_SAFE_INTEGER);
	const expected = readExpectation(body);

	if (
		entryId == null
		|| (timeBucketId != null && parsedBucketId == null)
		|| (startTime != null && parsedStartTime == null)
		|| (endTime != null && parsedEndTime == null)
		|| !parsedDescription.ok
		|| (newTags !== undefined && parsedNewTags == null)
		|| expected === "invalid"
	) {
		return new ActionResult<null>(false, "Could not update entry", null);
	}

	const entryService = resolve(event, "entryService");

	const result = await entryService.editEntry(user.id, {
		id: entryId,
		description: parsedDescription.value,
		timeBucketId: parsedBucketId ?? undefined,
		startTime: parsedStartTime ?? undefined,
		endTime: parsedEndTime ?? undefined,
		newTags: parsedNewTags ?? undefined,
		expected,
	});

	return new ActionResult<null>(
		result.success,
		result.success ? "Entry updated" : result.reason === "conflict" ? CONFLICT_MESSAGE : "Could not update entry",
		null,
	);
});

/** The `expected*` fields sent, `undefined` when none were, or "invalid" for one of the wrong type. */
function readExpectation(body: Record<string, unknown> | null | undefined): EditEntryExpectation | undefined | "invalid" {
	if (body == null) return undefined;
	const expected: EditEntryExpectation = {};
	const integerFields = [
		["expectedTimeBucketId", "timeBucketId"],
		["expectedStartTime", "startTime"],
		["expectedEndTime", "endTime"],
	] as const;
	for (const [field, key] of integerFields) {
		const value = body[field];
		if (value === undefined) continue;
		if (!Number.isSafeInteger(value)) return "invalid";
		expected[key] = value as number;
	}
	if (body.expectedDescription !== undefined) {
		if (body.expectedDescription !== null && typeof body.expectedDescription !== "string") return "invalid";
		expected.description = body.expectedDescription;
	}
	if (body.expectedTags !== undefined) {
		// Compared in memory via `sameIdSet` (never sent to SQL `IN (...)`), so
		// legacy entries with > 100 tags can still submit their read tag list.
		const expectedTags = parsePositiveInt32Array(body.expectedTags, Number.MAX_SAFE_INTEGER);
		if (expectedTags == null) return "invalid";
		expected.tagIds = expectedTags;
	}
	return Object.keys(expected).length === 0 ? undefined : expected;
}
