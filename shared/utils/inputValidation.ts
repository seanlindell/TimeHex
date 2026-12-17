import isIsoDate from "./isIsoDate";
import { GOAL_RANGE_MAX_SECONDS } from "./catalogValidation";

/** Largest id a PostgreSQL `integer` (`int4`) column holds. */
export const MAX_INT32 = 2_147_483_647;

/** Standard width of `varchar(255)` text columns in the schema. */
export const VARCHAR_MAX_LENGTH = 255;

/**
 * Maximum number of tag IDs accepted in a single entry or flow write (matching
 * the Toggl importer's 100-tag cap). Also prevents oversized `IN (...)` lists
 * from hitting PostgreSQL's 65,535 bind-parameter ceiling.
 */
export const MAX_TAGS_PER_ENTRY = 100;

const POSITIVE_DIGITS_PATTERN = /^\d+$/;
const SIGNED_DIGITS_PATTERN = /^-?\d+$/;

/**
 * Returns `value` when it is a plain JSON object (non-null, non-array), or
 * `null` otherwise. Prevents endpoints from throwing `TypeError` on empty,
 * `null`, array, or primitive request bodies.
 */
export function parsePlainObject(value: unknown): Record<string, unknown> | null {
	return value != null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

/**
 * Strict positive 32-bit integer for JSON request bodies and service
 * boundaries (`1..2147483647`). Refuses strings, floats, NaN, Infinity, zero,
 * negatives, and values above PostgreSQL `int4` range.
 */
export function parsePositiveInt32(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_INT32) {
		return null;
	}
	return value;
}

/**
 * Positive 32-bit integer for HTTP path and query parameters, where values
 * arrive as strings (`"42"`). Also accepts a valid `number`. Rejects arrays,
 * signs, whitespace, decimals, scientific notation, Infinity, and `> int32`.
 */
export function parsePositiveInt32Param(value: unknown): number | null {
	if (typeof value === "number") {
		return parsePositiveInt32(value);
	}
	if (typeof value !== "string" || !POSITIVE_DIGITS_PATTERN.test(value)) {
		return null;
	}
	const parsed = Number(value);
	return parsePositiveInt32(parsed);
}

/** Strict JS safe integer for JSON request bodies and timestamps. */
export function parseSafeInteger(value: unknown): number | null {
	return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

/**
 * Safe integer for HTTP query parameters (accepts integer strings like `"-5"`
 * or `"1700000000"`, or a safe integer number). Rejects arrays, decimals,
 * scientific notation, whitespace, and out-of-range values.
 */
export function parseSafeIntegerParam(value: unknown): number | null {
	if (typeof value === "number") {
		return Number.isSafeInteger(value) ? value : null;
	}
	if (typeof value !== "string" || !SIGNED_DIGITS_PATTERN.test(value)) {
		return null;
	}
	const parsed = Number(value);
	return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * Validates a JSON array of positive 32-bit integer IDs (`1..2147483647`),
 * returning the deduplicated list in first-seen order or `null` if `value` is
 * not an array, exceeds `maxLength`, or contains any invalid element.
 */
export function parsePositiveInt32Array(
	value: unknown,
	maxLength: number = MAX_TAGS_PER_ENTRY,
): number[] | null {
	if (!Array.isArray(value) || value.length > maxLength) return null;

	const seen = new Set<number>();
	const result: number[] = [];
	for (const item of value) {
		const id = parsePositiveInt32(item);
		if (id == null) return null;
		if (!seen.has(id)) {
			seen.add(id);
			result.push(id);
		}
	}
	return result;
}

/**
 * Validates a single `yyyy-MM-dd` ISO calendar date parameter. Rejects arrays,
 * non-strings, partial dates (`"2026"`), timestamps, negative years, and
 * non-existent dates (`"2026-02-30"`).
 */
export function parseIsoDateParam(value: unknown): string | null {
	return isIsoDate(value) ? value : null;
}

export interface BoundedStringOptions {
	minLength?: number;
	maxLength?: number;
	trim?: boolean;
}

/**
 * Validates a string against NUL bytes (which PostgreSQL UTF-8 text columns
 * reject with 500) and a code-point length window (`varchar(N)` semantics).
 * Returns the (optionally trimmed) string or `null` when invalid.
 */
export function parseBoundedString(
	value: unknown,
	options: BoundedStringOptions = {},
): string | null {
	if (typeof value !== "string" || value.includes("\u0000")) return null;

	const { minLength = 0, maxLength = VARCHAR_MAX_LENGTH, trim = false } = options;
	const normalized = trim ? value.trim() : value;
	const length = [...normalized].length;

	if (length < minLength || length > maxLength) return null;
	return normalized;
}

export type OptionalValueResult<T> =
	| { ok: true; value: T }
	| { ok: false };

/**
 * Validates an optional bounded string field (`undefined` and `null` pass
 * through untouched; any other value must satisfy `parseBoundedString`).
 */
export function parseOptionalBoundedString(
	value: unknown,
	options: BoundedStringOptions = {},
): OptionalValueResult<string | null | undefined> {
	if (value === undefined) return { ok: true, value: undefined };
	if (value === null) return { ok: true, value: null };

	const parsed = parseBoundedString(value, options);
	return parsed == null ? { ok: false } : { ok: true, value: parsed };
}

/**
 * Validates a goal override duration bound: `null` / `undefined` (unbounded)
 * or a whole number of seconds in `0..GOAL_RANGE_MAX_SECONDS` (matching
 * `catalogValidation.ts`).
 */
export function parseGoalOverrideBound(value: unknown): OptionalValueResult<number | null> {
	if (value == null) return { ok: true, value: null };
	if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > GOAL_RANGE_MAX_SECONDS) {
		return { ok: false };
	}
	return { ok: true, value };
}

/**
 * Validates an API key / device name: trimmed non-empty string with 1–255 code
 * points and no NUL bytes. Shared by `ApiKeyService` and auth/user endpoints
 * so invalid names are refused before creating an account or key.
 */
export function parseApiKeyName(value: unknown): string | null {
	return parseBoundedString(value, { minLength: 1, maxLength: VARCHAR_MAX_LENGTH, trim: true });
}
