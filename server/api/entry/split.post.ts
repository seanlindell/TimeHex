import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import {
	parseOptionalBoundedString,
	parsePositiveInt32,
	parseSafeInteger,
} from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		tags: [
			"Entries",
		],
		summary: "Split an entry into two",
		description: "Deletes the original and creates two new entries. Tags are copied to both halves.",
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"id",
							"splitTimestamp",
						],
						properties: {
							id: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
							},
							splitTimestamp: {
								type: "integer",
								description: "Unix timestamp to split at (seconds); must fall strictly inside the entry",
							},
							firstTimeBucketId: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
								description: "Defaults to original bucket",
							},
							secondTimeBucketId: {
								type: "integer",
								minimum: 1,
								maximum: 2147483647,
								description: "Defaults to original bucket",
							},
							firstDescription: {
								type: "string",
								description: "At most 255 characters; defaults to original description",
							},
							secondDescription: {
								type: "string",
								description: "At most 255 characters; defaults to original description",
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

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const body = await readJsonObject(event);
	if (body == null) {
		return new ActionResult<null>(false, "Could not split entry", null);
	}

	const entryId = parsePositiveInt32(body.id);
	const splitTimestamp = parseSafeInteger(body.splitTimestamp);
	const firstTimeBucketId = body.firstTimeBucketId == null ? undefined : parsePositiveInt32(body.firstTimeBucketId);
	const secondTimeBucketId = body.secondTimeBucketId == null ? undefined : parsePositiveInt32(body.secondTimeBucketId);
	const firstDescription = parseOptionalBoundedString(body.firstDescription);
	const secondDescription = parseOptionalBoundedString(body.secondDescription);

	if (
		entryId == null
		|| splitTimestamp == null
		|| (body.firstTimeBucketId != null && firstTimeBucketId == null)
		|| (body.secondTimeBucketId != null && secondTimeBucketId == null)
		|| !firstDescription.ok
		|| !secondDescription.ok
	) {
		return new ActionResult<null>(false, "Could not split entry", null);
	}

	const entryService = resolve(event, "entryService");

	const split = await entryService.splitEntry(user.id, {
		id: entryId,
		firstTimeBucketId: firstTimeBucketId ?? undefined,
		secondTimeBucketId: secondTimeBucketId ?? undefined,
		firstDescription: firstDescription.value,
		secondDescription: secondDescription.value,
		splitTimestamp,
	});

	return new ActionResult<null>(
		split,
		split ? "Entry split" : "Could not split entry",
		null,
	);
});
