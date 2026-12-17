import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { EditEntryExpectation } from "~/utils/server/services/interfaces/IEntryService";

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
							},
							description: {
								type: "string",
							},
							timeBucketId: {
								type: "integer",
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
								},
								description: "Tag IDs; replaces all existing tags. Omit to keep them.",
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
	const body = await readBody(event);
	const { id, description, timeBucketId, startTime, endTime, newTags } = body ?? {};

	const expected = readExpectation(body);
	if (expected === "invalid" || (newTags !== undefined && !isIdList(newTags))) {
		return new ActionResult<null>(false, "Could not update entry", null);
	}

	const entryService = resolve(event, "entryService");

	const result = await entryService.editEntry(user.id, {
		id: Number(id),
		description,
		timeBucketId,
		startTime,
		endTime,
		newTags,
		expected,
	});

	return new ActionResult<null>(
		result.success,
		result.success ? "Entry updated" : result.reason === "conflict" ? CONFLICT_MESSAGE : "Could not update entry",
		null,
	);
});

function isIdList(value: unknown): value is number[] {
	return Array.isArray(value) && value.every((item) => Number.isInteger(item));
}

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
		if (!Number.isInteger(value)) return "invalid";
		expected[key] = value as number;
	}
	if (body.expectedDescription !== undefined) {
		if (body.expectedDescription !== null && typeof body.expectedDescription !== "string") return "invalid";
		expected.description = body.expectedDescription;
	}
	if (body.expectedTags !== undefined) {
		if (!isIdList(body.expectedTags)) return "invalid";
		expected.tagIds = body.expectedTags;
	}
	return Object.keys(expected).length === 0 ? undefined : expected;
}
