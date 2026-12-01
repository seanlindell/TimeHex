import { DateTime } from "luxon";
import { TimezoneTimeline } from "~/utils/server/services/timezoneTimeline";

export const DEFAULT_ENTRY_QUERY_MIN_DURATION = 0;
export const DEFAULT_ENTRY_QUERY_MAX_DURATION: number | null = null;
export const LEGACY_MAX_DURATION_SECONDS = 23 * 60 * 60 + 59 * 60 + 59;
export const CUSTOM_QUERY_STORAGE_VERSION = 2;

export interface EntryQueryRange {
	startTime: number;
	endTime: number;
}

export interface YearMonth {
	year: number;
	month: number;
}

export function formatYearMonth(ym: YearMonth): string {
	return `${String(ym.year).padStart(4, "0")}-${String(ym.month).padStart(2, "0")}`;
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

export interface StoredCustomQuery {
	version?: unknown;
	startTime?: unknown;
	endTime?: unknown;
	description?: unknown;
	timeBucketIds?: unknown;
	minDuration?: unknown;
	maxDuration?: unknown;
	tagIds?: unknown;
	matchRule?: unknown;
}

export interface RestoredCustomQuery {
	startTime: number;
	endTime: number;
	description: string | undefined;
	timeBucketIds: number[] | undefined;
	minDuration: number;
	maxDuration: number | null;
	tagIds: number[];
	matchRule: string | undefined;
}

export interface LegacyPresetDetection {
	/** Recognizable legacy month-start preset (`YYYY-MM-01 00:00:00`), if any. */
	startMonth: YearMonth | null;
	/** Recognizable legacy month-end preset (`endOf("month")` `.999` or paired `23:59:59`), if any. */
	endMonth: YearMonth | null;
	/** True when stored timestamps are missing or non-finite and need the current-month default. */
	needsFallbackRange: boolean;
}

/**
 * Inspects a saved `sessionStorage` `customQuery` payload and independently
 * detects whether `startTime` and/or `endTime` are recognizable pre-upgrade
 * month presets (and which calendar month each belongs to), so callers can
 * resolve those months through the account's server `TimezoneTimeline` while
 * preserving any bound the user explicitly edited.
 */
export function detectLegacyPresetMonths(
	stored: StoredCustomQuery,
	accountZone: string,
): LegacyPresetDetection {
	const hasValidRange = typeof stored.startTime === "number" && Number.isFinite(stored.startTime)
		&& typeof stored.endTime === "number" && Number.isFinite(stored.endTime);

	if (!hasValidRange) {
		return { startMonth: null, endMonth: null, needsFallbackRange: true };
	}

	if (stored.version === CUSTOM_QUERY_STORAGE_VERSION) {
		return { startMonth: null, endMonth: null, needsFallbackRange: false };
	}

	const startDt = DateTime.fromSeconds(Math.floor(stored.startTime as number), { zone: accountZone });
	const endDt = DateTime.fromSeconds(Math.floor(stored.endTime as number), { zone: accountZone });

	const isStartFirstMidnight = startDt.isValid
		&& startDt.day === 1
		&& startDt.hour === 0
		&& startDt.minute === 0
		&& startDt.second === 0;
	const isEndLastSecond = endDt.isValid
		&& endDt.day === endDt.daysInMonth
		&& endDt.hour === 23
		&& endDt.minute === 59
		&& endDt.second === 59;
	const endHasFraction = !Number.isInteger(stored.endTime as number);

	const startMonth: YearMonth | null = isStartFirstMidnight
		? { year: startDt.year, month: startDt.month }
		: null;

	// A fractional endTime (`.999`) came directly from old `endOf("month").toSeconds()`,
	// because `InputTimestamp` only writes whole seconds. A whole-second `23:59:59`
	// on the last day of the month is treated as a legacy preset when paired with
	// the same month's opening midnight.
	const endMonth: YearMonth | null = (endHasFraction && isEndLastSecond)
		|| (isStartFirstMidnight && isEndLastSecond && startDt.year === endDt.year && startDt.month === endDt.month)
		? { year: endDt.year, month: endDt.month }
		: null;

	return { startMonth, endMonth, needsFallbackRange: false };
}

/**
 * Restores a `sessionStorage` `customQuery` payload and migrates recognizable
 * pre-upgrade defaults (`startOf("month")` / `endOf("month")` and the old 24h
 * `86399` max duration cap) independently while preserving any bound or filter
 * the user explicitly edited.
 */
export function migrateStoredCustomQuery(
	stored: StoredCustomQuery,
	resolveMonthRange: (month: YearMonth) => EntryQueryRange,
	fallbackRange: EntryQueryRange,
	accountZone: string,
): RestoredCustomQuery {
	const isLegacy = stored.version !== CUSTOM_QUERY_STORAGE_VERSION;
	const detected = detectLegacyPresetMonths(stored, accountZone);

	let startTime: number;
	let endTime: number;
	if (detected.needsFallbackRange) {
		startTime = fallbackRange.startTime;
		endTime = fallbackRange.endTime;
	}
	else {
		const rawStart = stored.startTime as number;
		const rawEnd = stored.endTime as number;

		startTime = detected.startMonth
			? resolveMonthRange(detected.startMonth).startTime
			: Math.floor(rawStart);

		if (detected.endMonth) {
			endTime = resolveMonthRange(detected.endMonth).endTime;
		}
		else if (isLegacy && !Number.isInteger(rawEnd)) {
			// Fractional end timestamp that didn't align with month-end in the
			// current zone (e.g. saved before a timezone change): advance `.999`
			// to its closing whole second rather than dropping the final second.
			endTime = Math.ceil(rawEnd);
		}
		else {
			endTime = Math.floor(rawEnd);
		}
	}

	const minDuration = typeof stored.minDuration === "number" && Number.isFinite(stored.minDuration)
		? Math.max(0, Math.floor(stored.minDuration))
		: DEFAULT_ENTRY_QUERY_MIN_DURATION;

	let maxDuration: number | null;
	if (isLegacy && stored.maxDuration === LEGACY_MAX_DURATION_SECONDS) {
		maxDuration = DEFAULT_ENTRY_QUERY_MAX_DURATION;
	}
	else if (typeof stored.maxDuration === "number" && Number.isFinite(stored.maxDuration)) {
		maxDuration = Math.max(0, Math.floor(stored.maxDuration));
	}
	else {
		maxDuration = DEFAULT_ENTRY_QUERY_MAX_DURATION;
	}

	const timeBucketIds = Array.isArray(stored.timeBucketIds)
		? stored.timeBucketIds.filter((id): id is number => typeof id === "number" && Number.isInteger(id))
		: undefined;
	const tagIds = Array.isArray(stored.tagIds)
		? stored.tagIds.filter((id): id is number => typeof id === "number" && Number.isInteger(id))
		: [];
	const description = typeof stored.description === "string" ? stored.description : undefined;
	const matchRule = typeof stored.matchRule === "string" ? stored.matchRule : undefined;

	return {
		startTime,
		endTime,
		description,
		timeBucketIds,
		minDuration,
		maxDuration,
		tagIds,
		matchRule,
	};
}
