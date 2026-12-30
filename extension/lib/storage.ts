import { storage } from "wxt/utils/storage";
import type { Bucket, BrowserTriggerView, CurrentFlow, Tag, TodayProgress } from "./api";
import type { ConnectRequest } from "./pkce";
import type { ClockFormat } from "../../shared/utils/clockFormat";
import type { TriggerDefinition } from "../../shared/triggers/definition";

/**
 * Everything the extension keeps, in `browser.storage.local` (this browser
 * only: never `storage.sync`, so the API key never travels through the
 * browser vendor's sync).
 */

export type Account = {
	server: string;
	apiKey: string;
	/** The key's id on the server, so signing out can revoke it. */
	keyId: number | null;
	clientName: string;
	connectedAt: number;
};

/** A trigger kept in this browser only. Same fields as a synced one (`BrowserTriggerView`). */
export type LocalTrigger = {
	Id: string;
	Name: string;
	Enabled: boolean;
	Position: number;
	Definition: TriggerDefinition;
	CreatedAt: number;
	UpdatedAt: number;
};

export type SyncedTriggers = {
	/** The server they came from; a cache from another server is ignored. */
	server: string;
	triggers: BrowserTriggerView[];
	fetchedAt: number;
};

export type Settings = {
	/** Where a new trigger is saved by default. */
	defaultScope: "synced" | "local";
	/** Show the running timer's bucket on the toolbar icon. */
	showBadge: boolean;
	/** Let `notify` actions (and the extension's own notices) show system notifications. */
	notifications: boolean;
};

export const DEFAULT_SETTINGS: Settings = { defaultScope: "synced", showBadge: true, notifications: true };

/** What the timer looked like before a trigger switched it, for `restoreTimer`. */
export type LastStarted = {
	triggerId: string;
	/** `StartTime` of the timer the trigger started; restoring only happens while it still runs. */
	startedStartTime: number;
	previous: { bucketId: number; tagIds: number[]; description: string | null } | null;
	at: number;
};

/** "Continue anyway" on the pause page: the trigger stays quiet on this host until `until`. */
export type Snooze = { triggerId: string; host: string; until: number };

export type RuntimeState = {
	/** When each trigger last fired, for its cooldown. */
	lastFired: Record<string, number>;
	snoozes: Snooze[];
	lastStarted: LastStarted | null;
};

/** The latest account state, shared by the popup and the background. */
export type AccountCache = {
	server: string;
	flow: CurrentFlow | null;
	flowAt: number;
	today: TodayProgress | null;
	todayAt: number;
	buckets: Bucket[];
	tags: Tag[];
	catalogAt: number;
	timezone: string | null;
	/** The account's 12-hour / 24-hour setting. */
	clockFormat: ClockFormat;
	/** Why the server and this extension don't fit (`version.ts`), worded for the person; null while they do. */
	mismatch: string | null;
	/** When the version behind `mismatch` was asked for. */
	versionAt: number;
	/** The last refresh's failure, worded for the person; null when it worked. */
	error: string | null;
};

export const accountItem = storage.defineItem<Account | null>("local:account", { fallback: null });
export const pendingConnectItem = storage.defineItem<ConnectRequest | null>("local:pendingConnect", { fallback: null });
export const localTriggersItem = storage.defineItem<LocalTrigger[]>("local:localTriggers", { fallback: [] });
export const syncedTriggersItem = storage.defineItem<SyncedTriggers | null>("local:syncedTriggers", { fallback: null });
/** Synced triggers switched off in this browser only. */
export const pausedHereItem = storage.defineItem<string[]>("local:pausedHere", { fallback: [] });
export const settingsItem = storage.defineItem<Settings>("local:settings", { fallback: DEFAULT_SETTINGS });
export const runtimeItem = storage.defineItem<RuntimeState>("local:runtime", {
	fallback: { lastFired: {}, snoozes: [], lastStarted: null },
});
export const cacheItem = storage.defineItem<AccountCache | null>("local:cache", { fallback: null });

/**
 * One line of "Recent activity" on the settings page: what a trigger did when
 * its page came up, or why it did nothing. It names the trigger and the site
 * and stays in this browser, like the rest of this storage.
 */
export type ActivityEntry = {
	at: number;
	/** Null for a failure before any trigger was picked. */
	trigger: string | null;
	host: string | null;
	outcome: "fired" | "notMet" | "unknown" | "failed";
	detail: string | null;
};
export const ACTIVITY_LIMIT = 30;
export const activityItem = storage.defineItem<ActivityEntry[]>("local:activity", { fallback: [] });

/** Adds entries to the top of the activity list, newest first, keeping the last `ACTIVITY_LIMIT`. */
export async function recordActivity(entries: readonly ActivityEntry[]): Promise<void> {
	if (entries.length === 0) return;
	const current = await activityItem.getValue();
	await activityItem.setValue([...[...entries].reverse(), ...current].slice(0, ACTIVITY_LIMIT));
}

/** How the last browser sign-in ended, for the settings page to show; cleared when it is read. */
export const connectOutcomeItem = storage.defineItem<{ ok: boolean; message: string; at: number } | null>("local:connectOutcome", {
	fallback: null,
});

export async function getSettings(): Promise<Settings> {
	return { ...DEFAULT_SETTINGS, ...(await settingsItem.getValue()) };
}
