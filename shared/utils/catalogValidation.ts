import type { GoalRange } from "../types/service/GoalRange";
import { normalizeHexColor } from "./color";

/**
 * The rules a bucket, tag or goal write is held to, in one place so the server,
 * the web forms and (by transcription) the iOS forms all say the same thing.
 *
 * The server is the authority: every function here is called from the service
 * layer on the way to the database, and the clients call the same ones only so
 * that a rejection is visible before the round trip rather than after it.
 *
 * Two conventions run through the file:
 *
 * - **Everything takes `unknown`.** These validate request bodies, and a body
 *   is whatever the client posted — a number where a name belongs, a missing
 *   field, `null`. Nothing here may assume its argument has a type.
 * - **Normalize, then check.** Names lose surrounding whitespace, codes are
 *   upper-cased, colors are expanded to `#rrggbb`. A client that differs from
 *   the rule only in spelling is corrected rather than refused.
 */

/** Longest name a bucket, tag or goal may carry — the width of the column. */
export const CATALOG_NAME_MAX_LENGTH = 255;

/**
 * A code is 3 or 4 letters or digits, upper-case.
 *
 * The codes are what the chips, pickers and rings render, so the length is a
 * layout constraint rather than a preference: a one-character code and a
 * ten-character one both break the places they appear. This is the rule iOS
 * has always enforced (`CodeRules` in `ManagementFields.swift`); lower-case
 * input is upper-cased rather than rejected, because that is what iOS does to
 * the field as you type and refusing it would be a difference without a
 * purpose.
 *
 * The alphabet is ASCII. `Å` upper-cases cleanly and reads as a letter to
 * Swift, so `CodeRules` had to be narrowed to match rather than let the app
 * enable a Save the server would refuse; and `ß` upper-cases to `SS`, which
 * would make normalization change a code's length.
 */
export const CATALOG_CODE_PATTERN = /^[A-Z0-9]{3,4}$/;

export const CATALOG_CODE_REQUIREMENT = "Code must be 3 or 4 letters or digits, such as WRK.";

export const CATALOG_COLOR_REQUIREMENT = "Color must be a six-digit hex value such as #4f46e5.";

/** Weights are relative multipliers; the day's percentage divides by their sum. */
export const GOAL_WEIGHT_MAX = 1000;

/**
 * The ceiling on a goal's bounds: seven days, in seconds.
 *
 * A range is one day type's target, so anything near this is already
 * nonsensical — but "one day" is not the true limit. A day's total comes from
 * every entry ending that day, and entries may be long or overlap, so a daily
 * sum can exceed 24 hours. The ceiling is here to refuse garbage (a bound of
 * 1e15, a NaN) rather than to express a semantic maximum, and it is set high
 * enough that no goal anyone means to write runs into it.
 */
export const GOAL_RANGE_MAX_SECONDS = 604800;

/** The name as it would be stored, or "" for anything that isn't a string. */
export function normalizeCatalogName(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

/** The code as it would be stored, or "" for anything that isn't a string. */
export function normalizeCatalogCode(value: unknown): string {
	return typeof value === "string" ? value.trim().toUpperCase() : "";
}

/** Why this name can't be stored, or null when it can. */
export function catalogNameError(value: unknown): string | null {
	const name = normalizeCatalogName(value);

	if (name.length === 0) return "Name is required.";
	// PostgreSQL text can't hold one, so it would fail only at the write.
	if (name.includes("\u0000")) return "Name can't contain a NUL character.";
	// Postgres counts characters and JavaScript counts UTF-16 units, so a name
	// of 128 emoji is 256 to `.length` and 128 to `varchar(255)`. Counting code
	// points is what makes the check mean "fits the column".
	if ([...name].length > CATALOG_NAME_MAX_LENGTH)
		return `Name must be ${CATALOG_NAME_MAX_LENGTH} characters or fewer.`;

	return null;
}

/** Why this code can't be stored, or null when it can. */
export function catalogCodeError(value: unknown): string | null {
	const code = normalizeCatalogCode(value);

	if (code.length === 0) return "Code is required.";
	if (!CATALOG_CODE_PATTERN.test(code)) return CATALOG_CODE_REQUIREMENT;

	return null;
}

/** Why this color can't be stored, or null when it can. */
export function catalogColorError(value: unknown): string | null {
	if (typeof value !== "string" || value.trim().length === 0) return "Color is required.";

	return normalizeHexColor(value) == null ? CATALOG_COLOR_REQUIREMENT : null;
}

/** The name/code/color trio every bucket, tag and goal starts with. */
export type CatalogIdentity = {
	name: string;
	code: string;
	color: string;
};

export type CatalogIdentityInput = {
	name?: unknown;
	code?: unknown;
	color?: unknown;
};

export type CatalogIdentityResult =
	| { identity: CatalogIdentity; error: null }
	| { identity: null; error: string };

/**
 * A field left out of an edit keeps what's stored.
 *
 * Only a genuinely absent field, though: `undefined` is what destructuring a
 * key the client never sent produces, while an explicit `null` is a value the
 * client chose to send, and a required field set to `null` is a malformed
 * request rather than an omission.
 */
function withStoredFallback(value: unknown, stored: string | undefined): unknown {
	return value === undefined && stored !== undefined ? stored : value;
}

/**
 * Whether this submission leaves a stored field as it is.
 *
 * Both spellings count, and both have to: `"ab"` posted against a stored
 * `"ab"` normalizes to `"AB"` and would look like a change, while `"ab"`
 * posted against a stored `"AB"` normalizes to the stored value and is one.
 * Comparing only the normalized form strands the first; comparing only the
 * raw form refuses the second.
 */
function isStoredValue(raw: unknown, normalized: string, stored: string | undefined): boolean {
	if (stored === undefined) return false;

	return raw === stored || normalized === stored;
}

/** One message per field, `null` where the field is fine. */
export type CatalogIdentityErrors = Record<keyof CatalogIdentity, string | null>;

/**
 * The trio, normalized, with the message each field would be refused for.
 *
 * Split out from `validateCatalogIdentity` because the forms want to mark the
 * field that is wrong and the services want the first reason to report; both
 * need the same answers, including the stored-value exemption.
 */
export function catalogIdentityErrors(
	input: CatalogIdentityInput,
	stored: CatalogIdentity | null = null,
): { identity: CatalogIdentity; errors: CatalogIdentityErrors } {
	const rawName = withStoredFallback(input.name, stored?.name);
	const name = normalizeCatalogName(rawName);
	const nameBroken = catalogNameError(name);
	const nameExempt = isStoredValue(rawName, name, stored?.name);

	const rawCode = withStoredFallback(input.code, stored?.code);
	const code = normalizeCatalogCode(rawCode);
	const codeBroken = catalogCodeError(code);
	const codeExempt = isStoredValue(rawCode, code, stored?.code);

	// The carve-out matters most on this field: `#f4a2b` and `#abcd` are both
	// stored somewhere. An unreadable color has no normalized form to compare,
	// so the stored one is matched against what was sent, trimmed or not.
	const rawColor = withStoredFallback(input.color, stored?.color);
	const color = normalizeHexColor(rawColor);
	const trimmedColor = typeof rawColor === "string" ? rawColor.trim() : rawColor;
	const colorExempt = isStoredValue(rawColor, trimmedColor as string, stored?.color);

	// A field that breaks a rule and is kept anyway is the stored one, so the row
	// keeps the spelling it already has rather than a normalized rewrite of it.
	return {
		identity: {
			name: nameBroken != null && nameExempt ? stored!.name : name,
			code: codeBroken != null && codeExempt ? stored!.code : code,
			color: color ?? stored?.color ?? "",
		},
		errors: {
			name: nameExempt ? null : nameBroken,
			code: codeExempt ? null : codeBroken,
			color: color != null || colorExempt ? null : catalogColorError(rawColor) ?? CATALOG_COLOR_REQUIREMENT,
		},
	};
}

/**
 * Validates and normalizes a name/code/color trio for a write.
 *
 * `stored` is the row being edited, and passing it turns on one carve-out: a
 * field submitted **exactly as it is already stored** is allowed through even
 * when it breaks the rules above. Rows written before these checks existed are
 * not rewritten, so without it a client that reads a row and posts it back
 * alongside one changed field — which is what every edit form does — could no
 * longer save that row at all. Anything the client actually changes is held to
 * the current rule, so no new invalid value can be written this way.
 */
export function validateCatalogIdentity(
	input: CatalogIdentityInput,
	stored: CatalogIdentity | null = null,
): CatalogIdentityResult {
	const { identity, errors } = catalogIdentityErrors(input, stored);

	for (const error of [errors.name, errors.code, errors.color]) {
		if (error != null) return { identity: null, error };
	}

	return { identity, error: null };
}

/** Why this goal weight can't be stored, or null when it can. */
export function goalWeightError(value: unknown): string | null {
	const weight = typeof value === "string" && value.trim().length > 0 ? Number(value) : value;

	if (typeof weight !== "number" || !Number.isFinite(weight)) return "Weight must be a number.";
	if (weight <= 0) return "Weight must be greater than 0.";
	if (weight > GOAL_WEIGHT_MAX) return `Weight must be at most ${GOAL_WEIGHT_MAX}.`;

	return null;
}

export type GoalWeightResult =
	| { weight: number; error: null }
	| { weight: null; error: string };

/**
 * A goal's weight as a finite, positive number.
 *
 * Zero is refused as well as the negatives and the NaNs: the day's percentage
 * divides by the sum of the day's weights, so a set of goals that all weigh
 * nothing produces `0 / 0` and a NaN percentage rather than a wrong one.
 */
export function validateGoalWeight(value: unknown): GoalWeightResult {
	const error = goalWeightError(value);
	if (error != null) return { weight: null, error };

	return { weight: Number(value), error: null };
}

/** The bounds and day type of one goal range, as a client submits them. */
export type GoalRangeInput = Pick<GoalRange, "Minimum" | "Maximum" | "TimeType">;

// A Record rather than a bare array so the type checker fails here, not at a
// call site, if the enum in the schema ever grows a day type.
const GOAL_TIME_TYPE_LOOKUP: Record<GoalRange["TimeType"], true> = {
	all_days: true,
	monday: true,
	tuesday: true,
	wednesday: true,
	thursday: true,
	friday: true,
	saturday: true,
	sunday: true,
	weekdays: true,
	weekends: true,
};

export const GOAL_TIME_TYPES = Object.keys(GOAL_TIME_TYPE_LOOKUP) as GoalRange["TimeType"][];

/** One end of a goal range: null (unbounded) or a whole number of seconds. */
function validateBound(value: unknown, label: string): { bound: number | null; error: null } | { bound: null; error: string } {
	if (value == null) return { bound: null, error: null };

	if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > GOAL_RANGE_MAX_SECONDS)
		return {
			bound: null,
			error: `${label} must be a whole number of seconds between 0 and ${GOAL_RANGE_MAX_SECONDS}.`,
		};

	return { bound: value, error: null };
}

export type GoalRangesResult =
	| { ranges: GoalRangeInput[]; error: null }
	| { ranges: null; error: string };

/**
 * Validates a goal's ranges and reduces them to the three fields that are
 * stored.
 *
 * The upper bound is a day: every range is one day type, and a range compares
 * against the time logged on a single day, so a minimum above 24 hours is not
 * a demanding goal but an unreachable one.
 */
export function validateGoalRanges(value: unknown): GoalRangesResult {
	if (!Array.isArray(value)) return { ranges: null, error: "Goal ranges must be a list." };

	const ranges: GoalRangeInput[] = [];

	for (const entry of value) {
		if (entry == null || typeof entry !== "object")
			return { ranges: null, error: "Each goal range must be an object." };

		const range = entry as Partial<GoalRangeInput>;

		// `hasOwn`, not `in`: `"toString" in lookup` is true, and that value would
		// reach the Postgres enum as a 500 instead of this message.
		if (typeof range.TimeType !== "string" || !Object.hasOwn(GOAL_TIME_TYPE_LOOKUP, range.TimeType))
			return { ranges: null, error: `Goal range TimeType must be one of: ${GOAL_TIME_TYPES.join(", ")}.` };

		const minimum = validateBound(range.Minimum, "Minimum");
		if (minimum.error != null) return { ranges: null, error: minimum.error };

		const maximum = validateBound(range.Maximum, "Maximum");
		if (maximum.error != null) return { ranges: null, error: maximum.error };

		if (minimum.bound != null && maximum.bound != null && minimum.bound > maximum.bound)
			return { ranges: null, error: "Minimum must not exceed maximum." };

		// One range per day type: `resolveGoalRange` takes the first match, and
		// the rows come back in no particular order, so a second range for the
		// same type would make the day's target depend on the query plan. The
		// database refuses the pair as well (migration 0028).
		if (ranges.some((other) => other.TimeType === range.TimeType))
			return { ranges: null, error: `Only one goal range per day type: ${range.TimeType} appears twice.` };

		ranges.push({ Minimum: minimum.bound, Maximum: maximum.bound, TimeType: range.TimeType });
	}

	return { ranges, error: null };
}

export type GoalBucketsResult =
	| { buckets: number[]; error: null }
	| { buckets: null; error: string };

/** The largest id a PostgreSQL `integer` column holds. */
const MAX_ROW_ID = 2_147_483_647;

/**
 * The goal's bucket ids, each once; ownership is the service's business,
 * shape is this one's.
 *
 * The selection is a set: listing a bucket twice means the same as listing it
 * once, so a repeat is dropped rather than refused. Stored twice, it counted
 * every entry in that bucket twice towards the goal (COR-2); the database now
 * refuses the pair as well (migration 0028).
 */
export function validateGoalBuckets(value: unknown): GoalBucketsResult {
	if (!Array.isArray(value)) return { buckets: null, error: "Buckets must be a list of bucket ids." };

	for (const bucketId of value) {
		if (typeof bucketId !== "number" || !Number.isInteger(bucketId) || bucketId <= 0 || bucketId > MAX_ROW_ID)
			return { buckets: null, error: "Buckets must be a list of bucket ids." };
	}

	return { buckets: [...new Set(value as number[])], error: null };
}

export type GoalFavoriteResult =
	| { favorite: boolean; error: null }
	| { favorite: null; error: string };

/**
 * The favorite flag, which has to actually be one.
 *
 * A missing flag is not "no": an edit versions the goal from the body it was
 * given, so defaulting a field the client left out would quietly clear the
 * star on a goal the caller only meant to rename.
 */
export function validateGoalFavorite(value: unknown): GoalFavoriteResult {
	if (typeof value !== "boolean") return { favorite: null, error: "Favorite must be true or false." };

	return { favorite: value, error: null };
}
