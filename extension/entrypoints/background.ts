import { browser, type Browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { currentAccount, refreshCache } from "../lib/account";
import { updateBadge } from "../lib/badge";
import { finishConnectFromTab } from "../lib/connect";
import {
	emptyTrackerState,
	observe,
	REPLACEMENT_WINDOW_MS,
	seedTrackerState,
	vanishedTabs,
	type Observation,
	type TrackerEvent,
	type TrackerState,
} from "../lib/engine/tracker";
import { loadRunnableTriggers, runTriggers } from "../lib/runner";
import {
	accountItem,
	cacheItem,
	connectOutcomeItem,
	getSettings,
	localTriggersItem,
	pausedHereItem,
	recordActivity,
	settingsItem,
	syncedTriggersItem,
} from "../lib/storage";
import { describeErrorInDetail } from "../lib/api";
import { syncTriggers } from "../lib/triggers";

const REFRESH_ALARM = "refresh";
const SYNC_ALARM = "sync-triggers";
const TRACKER_KEY = "tracker";

/**
 * The tracker's state lives in session storage where the browser has it, so
 * a background stopped between events (Manifest V3 does that constantly)
 * picks up where it left off. Without it (older Safari) it lives in memory
 * and is rebuilt from the open tabs on each start.
 *
 * It exists only while a trigger is on. With none to match, no tab's address
 * is kept: the Chrome Web Store allows collecting browsing activity only as
 * far as a feature needs it, and /privacy says the same.
 */
const sessionArea = (browser.storage as unknown as { session?: Browser.storage.StorageArea }).session;
let memoryState: TrackerState | null = null;

async function readTracker(): Promise<TrackerState> {
	if (sessionArea != null) {
		const stored = (await sessionArea.get(TRACKER_KEY))[TRACKER_KEY] as TrackerState | undefined;
		if (stored != null) return stored;
	} else if (memoryState != null) {
		return memoryState;
	}
	return await seedFromBrowser();
}

async function writeTracker(state: TrackerState): Promise<void> {
	if (sessionArea != null) await sessionArea.set({ [TRACKER_KEY]: state });
	else memoryState = state;
}

async function forgetTracker(): Promise<void> {
	if (sessionArea != null) await sessionArea.remove(TRACKER_KEY);
	else memoryState = null;
}

async function seedFromBrowser(): Promise<TrackerState> {
	try {
		const [tabs, focused] = await Promise.all([
			browser.tabs.query({}),
			browser.windows.getLastFocused().catch(() => null),
		]);
		return seedTrackerState(tabs.map((tab) => ({
			id: tab.id,
			url: tab.url,
			active: tab.active,
			windowFocused: focused != null && tab.windowId === focused.id,
		})));
	} catch {
		return emptyTrackerState();
	}
}

/** Observations are handled one at a time, in order: each reads and writes the tracker's state. */
let queue: Promise<void> = Promise.resolve();

function enqueue(observation: () => Promise<Observation | Observation[] | null>): void {
	queue = queue.then(async () => {
		try {
			const triggers = await loadRunnableTriggers();
			if (triggers.length === 0) {
				await forgetTracker();
				return;
			}
			const next = await observation();
			if (next == null) return;
			const observations = Array.isArray(next) ? next : [next];
			if (observations.length === 0) return;
			const tracked = triggers.map((trigger) => ({ id: trigger.id, match: trigger.definition.match }));
			let state = await readTracker();
			const heldBefore = state.heldClose ?? null;
			const events: TrackerEvent[] = [];
			for (const each of observations) {
				const result = observe(state, each, tracked);
				state = result.state;
				events.push(...result.events);
			}
			await writeTracker(state);
			const held = state.heldClose ?? null;
			if (held != null && (held.tabId !== heldBefore?.tabId || held.at !== heldBefore.at)) {
				setTimeout(() => enqueue(async () => ({ kind: "settle", tabId: held.tabId })), REPLACEMENT_WINDOW_MS);
			}
			if (events.length > 0) {
				const report = await runTriggers(events);
				if (report.fired.length > 0) console.info("TimeHex triggers fired:", report);
			}
		} catch (error) {
			console.error("TimeHex: handling a tab change failed", error);
			await recordActivity([{ at: Date.now(), trigger: null, host: null, outcome: "failed", detail: describeErrorInDetail(error) }]).catch(() => undefined);
		}
	});
}

/**
 * Starts watching the open tabs when the first trigger is turned on, so that
 * the next page it matches counts as opened, and stops after the last one.
 */
function onTriggersChanged(): void {
	enqueue(async () => {
		await writeTracker(await readTracker());
		return null;
	});
}

async function onConnectPage(tabId: number, url: string | undefined): Promise<void> {
	const outcome = await finishConnectFromTab(url);
	if (outcome == null) return;
	await connectOutcomeItem.setValue({ ok: outcome.ok, message: outcome.ok ? "Connected" : outcome.message, at: Date.now() });
	if (outcome.ok) {
		await browser.tabs.remove(tabId).catch(() => undefined);
		await browser.runtime.openOptionsPage().catch(() => undefined);
	}
}

async function refreshAll(): Promise<void> {
	if ((await currentAccount()) == null) return;
	await refreshCache({ flow: true, today: false, catalog: true, force: false });
}

export default defineBackground(() => {
	// Listeners are registered first and synchronously: a Manifest V3
	// background woken by an event only receives it if they already exist.
	browser.tabs.onUpdated.addListener((tabId, change, tab) => {
		if (change.url === undefined) return;
		void onConnectPage(tabId, change.url);
		enqueue(async () => ({ kind: "navigate", tabId, url: change.url ?? tab.url ?? null }));
	});

	browser.tabs.onActivated.addListener(({ tabId, windowId }) => {
		enqueue(async () => {
			const focused = await browser.windows.getLastFocused().catch(() => null);
			if (focused != null && focused.id !== windowId) return null;
			const tab = await browser.tabs.get(tabId).catch(() => null);
			return { kind: "focus", tabId, url: tab?.url ?? null };
		});
	});

	browser.windows.onFocusChanged.addListener((windowId) => {
		if (windowId === browser.windows.WINDOW_ID_NONE) return;
		enqueue(async () => {
			const [tab] = await browser.tabs.query({ active: true, windowId });
			return tab?.id == null ? null : { kind: "focus", tabId: tab.id, url: tab.url ?? null };
		});
	});

	browser.tabs.onRemoved.addListener((tabId) => {
		enqueue(async () => ({ kind: "close", tabId }));
	});

	// A prerendered page swapped in for a tab: the same tab under a new id.
	browser.tabs.onReplaced?.addListener((addedTabId, removedTabId) => {
		enqueue(async () => {
			const tab = await browser.tabs.get(addedTabId).catch(() => null);
			return { kind: "replace", removedTabId, addedTabId, url: tab == null ? undefined : tab.url ?? null };
		});
	});

	// First, before any event that woke the background: keep a state seeded
	// from the open tabs, and close the tabs a stored one remembers that are
	// gone, so a stale tab never keeps a site "open".
	enqueue(async () => {
		const state = await readTracker();
		await writeTracker(state);
		const open = await browser.tabs.query({}).catch(() => null);
		if (open == null) return null;
		return vanishedTabs(state, open.flatMap((tab) => (tab.id == null ? [] : [tab.id])));
	});

	browser.alarms.onAlarm.addListener((alarm) => {
		if (alarm.name === REFRESH_ALARM) void refreshAll();
		if (alarm.name === SYNC_ALARM) void syncTriggers();
	});

	// Everything that decides which triggers this browser runs.
	localTriggersItem.watch(onTriggersChanged);
	syncedTriggersItem.watch(onTriggersChanged);
	pausedHereItem.watch(onTriggersChanged);
	accountItem.watch(onTriggersChanged);

	cacheItem.watch(async (cache) => updateBadge(cache, await getSettings()));
	settingsItem.watch(async () => updateBadge(await cacheItem.getValue(), await getSettings()));

	browser.runtime.onInstalled.addListener(async ({ reason }) => {
		if (reason === "install" && (await currentAccount()) == null) await browser.runtime.openOptionsPage();
	});

	void (async () => {
		// Recreated on every start: browsers drop alarms on update, and
		// creating one that exists only resets its schedule.
		if ((await browser.alarms.get(REFRESH_ALARM)) == null) await browser.alarms.create(REFRESH_ALARM, { periodInMinutes: 1 });
		if ((await browser.alarms.get(SYNC_ALARM)) == null) await browser.alarms.create(SYNC_ALARM, { periodInMinutes: 15 });
		await updateBadge(await cacheItem.getValue(), await getSettings());
		// A Manifest V3 background starts many times a day; sync on start
		// only when the copy is old, and leave the rest to the alarm.
		const synced = await syncedTriggersItem.getValue();
		if (synced == null || Date.now() - synced.fetchedAt > 5 * 60_000) await syncTriggers();
		await refreshAll();
	})();
});
