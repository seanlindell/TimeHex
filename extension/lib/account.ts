import {
	describeErrorInDetail,
	SignedOutError,
	TimeHexApi,
	type Bucket,
	type BucketTotalView,
	type CurrentFlow,
	type Tag,
	type TodayProgress,
} from "./api";
import { DEFAULT_CLOCK_FORMAT, isClockFormat } from "../../shared/utils/clockFormat";
import { accountItem, cacheItem, syncedTriggersItem, type Account, type AccountCache } from "./storage";

/** How old each part of the cache may be before it is fetched again. */
export const FLOW_MAX_AGE_MS = 30_000;
export const TODAY_MAX_AGE_MS = 60_000;
export const CATALOG_MAX_AGE_MS = 10 * 60_000;

export async function currentAccount(): Promise<Account | null> {
	return await accountItem.getValue();
}

export function apiFor(account: Account): TimeHexApi {
	return new TimeHexApi({ server: account.server, apiKey: account.apiKey });
}

function emptyCache(server: string): AccountCache {
	return {
		server,
		flow: null,
		flowAt: 0,
		today: null,
		todayAt: 0,
		buckets: [],
		tags: [],
		catalogAt: 0,
		timezone: null,
		clockFormat: DEFAULT_CLOCK_FORMAT,
		error: null,
	};
}

/**
 * The cache for this account's server; a cache left by another server is
 * discarded. One stored by an earlier version of the extension can lack a
 * field, which then starts empty.
 */
export async function readCache(account: Account): Promise<AccountCache> {
	const cache = await cacheItem.getValue();
	return cache != null && cache.server === account.server ? { ...emptyCache(account.server), ...cache } : emptyCache(account.server);
}

/** Whether the browser is still signed in with `account`: an answer for one account must not land in another's state. */
export async function stillSignedInAs(account: Account): Promise<boolean> {
	const latest = await currentAccount();
	return latest?.server === account.server && latest.apiKey === account.apiKey;
}

/**
 * Forgets the account: the key, the cache and the synced triggers, which
 * belong to it. This browser's own triggers stay. Given the account a
 * request was made for, only while the browser is still signed in with it:
 * a late 401 for an old key leaves the account that replaced it alone.
 */
export async function forgetAccount(expected?: Account): Promise<void> {
	if (expected != null && !(await stillSignedInAs(expected))) return;
	await accountItem.setValue(null);
	await cacheItem.setValue(null);
	await syncedTriggersItem.setValue(null);
}

export type RefreshParts = { flow?: boolean; today?: boolean; catalog?: boolean; force?: boolean };

/**
 * Brings the cache up to date: each requested part is fetched when it is
 * older than its limit (or always, with `force`). A key the server no longer
 * accepts signs the extension out. Failures are recorded in `error` rather
 * than thrown, so the popup can keep showing what it last knew.
 */
export async function refreshCache(parts: RefreshParts = { flow: true, today: true, catalog: true }): Promise<AccountCache | null> {
	const account = await currentAccount();
	if (account == null) return null;
	const api = apiFor(account);
	const before = await readCache(account);
	const askedAt = Date.now();
	const stale = (at: number, maxAge: number) => parts.force === true || askedAt - at > maxAge;

	const ask = () => Promise.all([
		parts.flow && stale(before.flowAt, FLOW_MAX_AGE_MS) ? api.getCurrentFlow() : null,
		parts.today && stale(before.todayAt, TODAY_MAX_AGE_MS) ? api.getToday() : null,
		parts.catalog && stale(before.catalogAt, CATALOG_MAX_AGE_MS) ? api.getBuckets() : null,
		parts.catalog && stale(before.catalogAt, CATALOG_MAX_AGE_MS) ? api.getTags() : null,
		parts.catalog && stale(before.catalogAt, CATALOG_MAX_AGE_MS) ? api.getTimezone() : null,
		parts.catalog && stale(before.catalogAt, CATALOG_MAX_AGE_MS) ? api.getAccountSettings() : null,
	]);
	let answers: Awaited<ReturnType<typeof ask>> | null = null;
	let error: string | null = null;
	try {
		answers = await ask();
	} catch (failure) {
		if (failure instanceof SignedOutError) {
			await forgetAccount(account);
			return null;
		}
		error = describeErrorInDetail(failure);
	}

	// Signed out (or switched server) while the requests ran: keep nothing.
	if (!(await stillSignedInAs(account))) return null;

	// Merge into the cache as it is now, not as it was when the requests left:
	// a timer change stored meanwhile (`storeFlow`) or another refresh that
	// landed first is newer than these answers, and so is everything that
	// follows from the timer.
	const [flow, today, buckets, tags, timezone, settings] = answers ?? [null, null, null, null, null, null];
	const cache = await readCache(account);
	const fetchedAt = Date.now();
	const timerMovedOn = cache.flowAt > askedAt;
	if (flow != null && !timerMovedOn) Object.assign(cache, { flow, flowAt: fetchedAt });
	if (today != null && !timerMovedOn && cache.todayAt <= askedAt) Object.assign(cache, { today, todayAt: fetchedAt });
	if (buckets != null && tags != null && cache.catalogAt <= askedAt) {
		Object.assign(cache, {
			buckets: buckets.filter((bucket) => !bucket.Deleted),
			tags,
			timezone: timezone?.TimezoneName ?? null,
			clockFormat: isClockFormat(settings?.ClockFormat) ? settings.ClockFormat : DEFAULT_CLOCK_FORMAT,
			catalogAt: fetchedAt,
		});
	}
	cache.error = error;
	await cacheItem.setValue(cache);
	return cache;
}

/** Records a timer the caller has just read or changed, so the badge and popup follow at once. */
export async function storeFlow(flow: CurrentFlow): Promise<void> {
	const account = await currentAccount();
	if (account == null) return;
	const cache = await readCache(account);
	await cacheItem.setValue({ ...cache, flow, flowAt: Date.now(), todayAt: 0 });
}

/** Today's date (`YYYY-MM-DD`) in the account's timezone, or the browser's when it is not known. */
export function todayIn(timezone: string | null, now = new Date()): string {
	const format = (zone: string | undefined) => new Intl.DateTimeFormat("en-CA", {
		timeZone: zone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(now);
	try {
		return format(timezone ?? undefined);
	} catch {
		return format(undefined);
	}
}

/**
 * Seconds in each bucket today: the logged entries, plus the running timer's
 * time since the day began (or since it started, if later).
 */
export function bucketSecondsToday(
	totals: readonly BucketTotalView[],
	flow: CurrentFlow | null,
	dayStart: number,
	serverNowSeconds: number,
): Map<number, number> {
	const seconds = new Map<number, number>();
	for (const total of totals) seconds.set(total.TimeBucketId, (seconds.get(total.TimeBucketId) ?? 0) + total.TotalDuration);
	if (flow?.IsRunning && flow.TimeBucketId != null && flow.StartTime != null) {
		const running = Math.max(0, serverNowSeconds - Math.max(flow.StartTime, dayStart));
		seconds.set(flow.TimeBucketId, (seconds.get(flow.TimeBucketId) ?? 0) + running);
	}
	return seconds;
}

/** The server's clock now, from the `ServerTime` of the last timer read; the browser's when unknown. */
export function serverNowSeconds(cache: AccountCache | null, now = Date.now()): number {
	const flow = cache?.flow;
	if (flow?.ServerTime == null || cache == null) return Math.floor(now / 1000);
	return Math.floor(flow.ServerTime + (now - cache.flowAt) / 1000);
}

export type { Bucket, Tag, TodayProgress, CurrentFlow };
