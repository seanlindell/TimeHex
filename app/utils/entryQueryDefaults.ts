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

function isLegacyWholeSecondMonthEnd(startTime: number, endTime: number, zone: string): boolean {
	const start = DateTime.fromSeconds(startTime, { zone });
	const end = DateTime.fromSeconds(endTime, { zone });
	if (!start.isValid || !end.isValid) return false;
	const isMonthStart = start.day === 1 && start.hour === 0 && start.minute === 0 && start.second === 0;
	const isSameMonthEnd = end.year === start.year
		&& end.month === start.month
		&& end.day === end.daysInMonth
		&& end.hour === 23
		&& end.minute === 59
		&& end.second === 59;
	return isMonthStart && isSameMonthEnd;
}

/**
 * Restores a `sessionStorage` `customQuery` payload and migrates recognizable
 * pre-upgrade defaults (`endOf("month")` `.999` / `23:59:59` and the old 24h
 * `86399` max duration cap) to the new defaults while preserving explicit
 * filters the user chose.
 */
export function migrateStoredCustomQuery(
	stored: StoredCustomQuery,
	currentMonthRange: EntryQueryRange,
	accountZone: string,
	now: DateTime,
): RestoredCustomQuery {
	const isLegacy = stored.version !== CUSTOM_QUERY_STORAGE_VERSION;

	let startTime: number;
	let endTime: number;
	if (
		typeof stored.startTime === "number" && Number.isFinite(stored.startTime)
		&& typeof stored.endTime === "number" && Number.isFinite(stored.endTime)
	) {
		if (isLegacy && !Number.isInteger(stored.endTime)) {
			// Old `defaultRange()` wrote `accountNow().endOf("month").toSeconds()`,
			// which always had fractional `.999` seconds; `InputTimestamp` only
			// writes whole seconds.
			const legacyStart = DateTime.fromSeconds(Math.floor(stored.startTime), { zone: accountZone });
			const isCurrentMonth = legacyStart.isValid
				&& legacyStart.year === now.year
				&& legacyStart.month === now.month;
			if (isCurrentMonth) {
				startTime = currentMonthRange.startTime;
				endTime = currentMonthRange.endTime;
			}
			else if (legacyStart.isValid && legacyStart.day === 1 && legacyStart.hour === 0 && legacyStart.minute === 0 && legacyStart.second === 0) {
				const migratedMonth = defaultEntryQueryRange(legacyStart);
				startTime = migratedMonth.startTime;
				endTime = migratedMonth.endTime;
			}
			else {
				startTime = Math.floor(stored.startTime);
				endTime = Math.ceil(stored.endTime);
			}
		}
		else if (isLegacy && isLegacyWholeSecondMonthEnd(Math.floor(stored.startTime), Math.floor(stored.endTime), accountZone)) {
			const legacyStart = DateTime.fromSeconds(Math.floor(stored.startTime), { zone: accountZone });
			const isCurrentMonth = legacyStart.year === now.year && legacyStart.month === now.month;
			if (isCurrentMonth) {
				startTime = currentMonthRange.startTime;
				endTime = currentMonthRange.endTime;
			}
			else {
				const migratedMonth = defaultEntryQueryRange(legacyStart);
				startTime = migratedMonth.startTime;
				endTime = migratedMonth.endTime;
			}
		}
		else {
			startTime = Math.floor(stored.startTime);
			endTime = Math.floor(stored.endTime);
		}
	}
	else {
		startTime = currentMonthRange.startTime;
		endTime = currentMonthRange.endTime;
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
