import { DateTime } from "luxon";
import { TimezoneTimeline } from "~/utils/server/services/timezoneTimeline";

export const DEFAULT_ENTRY_QUERY_MIN_DURATION = 0;
export const DEFAULT_ENTRY_QUERY_MAX_DURATION: number | null = null;
export const MAX_DURATION_PICKER_SECONDS = 23 * 60 * 60 + 59 * 60 + 59;
const CUSTOM_QUERY_STORAGE_VERSION = 2;

export type QueryRangeMode = "current_month" | "custom";

export interface EntryQueryRange {
	startTime: number;
	endTime: number;
}

/**
 * Resolves the calendar month `year`-`month` through `timeline` using the same
 * `boundary(startDate)` / `boundary(nextMonthStartDate)` calls as
 * `ReportService.getBucketTotals`. Pairing `(startTime, endTime]` with this
 * range covers every second of the month — including repeated midnights (e.g.
 * `America/Havana` fall-back) and mid-month timezone changes — with no gaps or
 * overlaps between consecutive months.
 */
export function monthRangeFromTimeline(
	timeline: TimezoneTimeline,
	year: number,
	month: number,
): EntryQueryRange {
	const firstOfMonth = DateTime.fromObject({ year, month, day: 1 }, { zone: "utc" });
	const startDate = firstOfMonth.toISODate()!;
	const nextMonthStartDate = firstOfMonth.plus({ months: 1 }).toISODate()!;
	return {
		startTime: timeline.boundary(startDate),
		endTime: timeline.boundary(nextMonthStartDate),
	};
}

/**
 * Default range for `/entryquery` covering `now`'s calendar month.
 * When `timeline` is supplied, uses the account's full timezone history;
 * otherwise constructs a single-zone `TimezoneTimeline` so repeated midnights
 * still resolve to the first midnight, matching `ReportService`.
 */
export function defaultEntryQueryRange(
	now: DateTime,
	timeline?: TimezoneTimeline,
): EntryQueryRange {
	const activeTimeline = timeline ?? new TimezoneTimeline([], now.zoneName ?? "UTC");
	return monthRangeFromTimeline(activeTimeline, now.year, now.month);
}

export interface EntryQueryFormState extends EntryQueryRange {
	description: string | undefined;
	timeBucketIds: number[] | undefined;
	minDuration: number;
	maxDuration: number | null;
	tagIds: number[];
	matchRule: string;
}

type StoredRange = { rangeMode: "current_month" } | ({ rangeMode: "custom" } & EntryQueryRange);
type StoredCustomQuery = Omit<EntryQueryFormState, keyof EntryQueryRange>
	& StoredRange
	& { version: typeof CUSTOM_QUERY_STORAGE_VERSION };

export function buildStoredCustomQuery(
	{ startTime, endTime, ...filters }: EntryQueryFormState,
	rangeMode: QueryRangeMode,
): StoredCustomQuery {
	const range: StoredRange = rangeMode === "custom"
		? { rangeMode, startTime, endTime }
		: { rangeMode };
	return { version: CUSTOM_QUERY_STORAGE_VERSION, ...filters, ...range };
}

/**
 * Parses a version-2 `sessionStorage` `customQuery` payload.
 * Pre-upgrade (unversioned) or malformed entries return `null` so the caller
 * discards them and starts cleanly from the server's default range.
 */
export function parseStoredCustomQuery(raw: string | null): StoredCustomQuery | null {
	if (raw == null) return null;

	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	}
	catch {
		return null;
	}

	if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
		return null;
	}

	const record = parsed as Record<string, unknown>;
	if (record.version !== CUSTOM_QUERY_STORAGE_VERSION) {
		return null;
	}

	const { startTime, endTime } = record;
	// Earlier v2 saves have concrete bounds and no mode. Keep those instants
	// as stored, since there is no record of how the bounds were chosen.
	const range: StoredRange = record.rangeMode !== "current_month"
		&& typeof startTime === "number" && Number.isFinite(startTime)
		&& typeof endTime === "number" && Number.isFinite(endTime)
		? { rangeMode: "custom", startTime, endTime }
		: { rangeMode: "current_month" };

	const minDuration = typeof record.minDuration === "number" && Number.isFinite(record.minDuration)
		? Math.max(0, Math.floor(record.minDuration))
		: DEFAULT_ENTRY_QUERY_MIN_DURATION;
	const maxDuration = typeof record.maxDuration === "number" && Number.isFinite(record.maxDuration)
		? Math.max(0, Math.floor(record.maxDuration))
		: DEFAULT_ENTRY_QUERY_MAX_DURATION;

	const timeBucketIds = Array.isArray(record.timeBucketIds)
		? record.timeBucketIds.filter((id): id is number => typeof id === "number" && Number.isInteger(id))
		: undefined;
	const tagIds = Array.isArray(record.tagIds)
		? record.tagIds.filter((id): id is number => typeof id === "number" && Number.isInteger(id))
		: [];
	const description = typeof record.description === "string" ? record.description : undefined;
	const matchRule = typeof record.matchRule === "string" ? record.matchRule : "bucket_or_all_tags";

	return {
		version: CUSTOM_QUERY_STORAGE_VERSION,
		...range,
		description,
		timeBucketIds,
		minDuration,
		maxDuration,
		tagIds,
		matchRule,
	};
}
