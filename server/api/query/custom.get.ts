import authorizeRequest from "~/utils/authorizeRequest";
import type { EntrySearchInput } from "~/utils/server/services/interfaces/IEntryService";
import { entryMatchRules, type EntryMatchRule } from "~~/shared/types/entryMatchRule";

defineRouteMeta({
	openAPI: {
		tags: [
			"Query",
		],
		summary: "Search entries by date range, duration, bucket, description, and tags",
		description: "Matches entries whose end time falls in `(start, end]` and whose duration falls in `[minDuration, maxDuration]` (both duration bounds inclusive; omit `maxDuration` for no upper limit). Pass `bucketIds` and `tagIds` as repeated query params (e.g. `?bucketIds=1&bucketIds=2`); duplicate IDs are deduplicated.",
		parameters: [
			{
				name: "start",
				in: "query",
				required: true,
				description: "Unix timestamp (seconds), exclusive lower bound on entry end time (fixed-point decimal values without exponent notation are floored)",
				schema: {
					type: "number",
					minimum: 0,
					maximum: 9007199254740991,
				},
			},
			{
				name: "end",
				in: "query",
				required: true,
				description: "Unix timestamp (seconds), inclusive upper bound on entry end time (fixed-point decimal values without exponent notation are floored)",
				schema: {
					type: "number",
					minimum: 0,
					maximum: 9007199254740991,
				},
			},
			{
				name: "minDuration",
				in: "query",
				description: "Inclusive minimum duration in seconds (default 0)",
				schema: {
					type: "integer",
					minimum: 0,
					maximum: 9007199254740991,
				},
			},
			{
				name: "maxDuration",
				in: "query",
				description: "Inclusive maximum duration in seconds; omit for no upper limit",
				schema: {
					type: "integer",
					minimum: 0,
					maximum: 9007199254740991,
				},
			},
			{
				name: "bucketIds",
				in: "query",
				description: "Repeatable positive bucket IDs (deduplicated); omit for any bucket",
				style: "form",
				explode: true,
				schema: {
					type: "array",
					items: {
						type: "integer",
						minimum: 1,
						maximum: 2147483647,
					},
				},
			},
			{
				name: "tagIds",
				in: "query",
				description: "Repeatable positive tag IDs (deduplicated); omit for any tag",
				style: "form",
				explode: true,
				schema: {
					type: "array",
					items: {
						type: "integer",
						minimum: 1,
						maximum: 2147483647,
					},
				},
			},
			{
				name: "matchRule",
				in: "query",
				description: "How bucketIds and tagIds combine; an empty list drops its side. Default \"bucket_or_all_tags\"",
				schema: {
					type: "string",
					enum: [
						"bucket_or_all_tags",
						"bucket_or_any_tags",
						"bucket_and_all_tags",
						"bucket_and_any_tags",
					],
				},
			},
			{
				name: "description",
				in: "query",
				description: "Case-insensitive literal substring match",
				schema: {
					type: "string",
				},
			},
		],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							properties: {
								Query: {
									type: "array",
									items: {
										$ref: "#/components/schemas/EntryView",
									},
									description: "Same shape as the Entries endpoints",
								},
								EntryCount: {
									type: "integer",
								},
								TotalDuration: {
									type: "integer",
									description: "Seconds",
								},
								FormattedDuration: {
									type: "string",
								},
							},
						},
					},
				},
			},
			400: {
				description: "Missing or invalid query parameter",
			},
		},
	},
});

const MAX_INT32 = 2_147_483_647;
const MAX_SAFE_INT_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function parseSafeInteger(value: unknown): number | null {
	if (typeof value === "number") {
		return Number.isSafeInteger(value) ? value : null;
	}
	if (typeof value !== "string" || !/^-?\d+$/.test(value)) {
		return null;
	}
	const parsed = Number(value);
	return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * Parses a non-negative Unix timestamp in seconds, accepting fixed-point
 * decimal strings/numbers without exponent notation (such as Luxon's
 * `.endOf("month").toSeconds()` sent by an already-open pre-upgrade tab) and
 * flooring them without IEEE-754 rounding.
 */
function parseFlooredNonNegativeTimestamp(value: unknown): number | null {
	if (typeof value === "number") {
		if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) return null;
		return Math.floor(value);
	}
	if (typeof value !== "string") return null;
	const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
	if (!match) return null;

	const trimmedInt = match[1]!.replace(/^0+(?=\d)/, "");
	if (trimmedInt.length > 16) return null;
	const intPart = BigInt(trimmedInt);
	const hasNonZeroFraction = /[1-9]/.test(match[2] ?? "");

	// Check the exact decimal value against Number.MAX_SAFE_INTEGER before
	// converting, so values like 9007199254740991.4 are refused rather than
	// rounded down, and 1796097599.999999999 floors to 1796097599 rather than
	// rounding up to 1796097600.
	if (intPart > MAX_SAFE_INT_BIGINT || (intPart === MAX_SAFE_INT_BIGINT && hasNonZeroFraction)) {
		return null;
	}

	return Number(intPart);
}

function parsePositiveInt32List(raw: unknown, paramName: string): number[] {
	if (raw === undefined) return [];
	const values = Array.isArray(raw) ? raw : [raw];
	const parsed: number[] = [];
	for (const item of values) {
		const id = parseSafeInteger(item);
		if (id == null || id < 1 || id > MAX_INT32) {
			throw createError({ statusCode: 400, statusMessage: `${paramName} must contain positive integers` });
		}
		parsed.push(id);
	}
	return [...new Set(parsed)];
}

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const query = getQuery(event);

	const startTime = parseFlooredNonNegativeTimestamp(query.start);
	if (startTime == null) {
		throw createError({ statusCode: 400, statusMessage: "start must be a non-negative Unix timestamp" });
	}

	const endTime = parseFlooredNonNegativeTimestamp(query.end);
	if (endTime == null) {
		throw createError({ statusCode: 400, statusMessage: "end must be a non-negative Unix timestamp" });
	}

	let minDuration = 0;
	if (query.minDuration !== undefined) {
		const parsedMin = parseSafeInteger(query.minDuration);
		if (parsedMin == null || parsedMin < 0) {
			throw createError({ statusCode: 400, statusMessage: "minDuration must be a non-negative integer" });
		}
		minDuration = parsedMin;
	}

	let maxDuration: number | null = null;
	if (query.maxDuration !== undefined) {
		const parsedMax = parseSafeInteger(query.maxDuration);
		if (parsedMax == null || parsedMax < 0) {
			throw createError({ statusCode: 400, statusMessage: "maxDuration must be a non-negative integer" });
		}
		maxDuration = parsedMax;
	}

	const bucketIds = parsePositiveInt32List(query.bucketIds, "bucketIds");
	const tagIds = parsePositiveInt32List(query.tagIds, "tagIds");

	let description: string | null = null;
	if (query.description !== undefined && query.description !== "") {
		if (typeof query.description !== "string" || query.description.includes("\u0000")) {
			throw createError({ statusCode: 400, statusMessage: "description must be a single string" });
		}
		description = query.description;
	}

	let matchRule: EntryMatchRule = "bucket_or_all_tags";
	if (query.matchRule !== undefined && query.matchRule !== "") {
		if (typeof query.matchRule !== "string" || !entryMatchRules.includes(query.matchRule as EntryMatchRule)) {
			throw createError({ statusCode: 400, statusMessage: "Invalid matchRule" });
		}
		matchRule = query.matchRule as EntryMatchRule;
	}

	const filters: EntrySearchInput = {
		startTime,
		endTime,
		minDuration,
		maxDuration,
		bucketIds,
		description,
		tagIds,
		matchRule,
	};

	const entryService = resolve(event, "entryService");

	return await entryService.searchEntries(user.id, filters);
});
