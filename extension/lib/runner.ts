import { browser } from "wxt/browser";
import { describeError, describeErrorInDetail, SignedOutError, type CurrentFlow, type TimeHexApi } from "./api";
import {
	apiFor,
	bucketSecondsToday,
	currentAccount,
	forgetAccount,
	readCache,
	refreshCache,
	requireFittingServer,
	serverNowSeconds,
	storeFlow,
	todayIn,
} from "./account";
import { conditionNeeds, evaluateCondition, mergeNeeds, type ConditionContext } from "./engine/conditions";
import { candidatesFor, hostOf, planActions, runnableTriggers, type PlannedAction, type RunnableTrigger } from "./engine/plan";
import type { TrackerEvent } from "./engine/tracker";
import { getSettings, localTriggersItem, pausedHereItem, recordActivity, runtimeItem, type Account, type ActivityEntry, type RuntimeState } from "./storage";
import { syncedFor } from "./triggers";
import { flagOnBadge } from "./badge";
import { TIMER_ACTIONS } from "../../shared/triggers/definition";
import { matchesTriggerUrl } from "../../shared/triggers/match";

/** The triggers this browser runs right now. */
export async function loadRunnableTriggers(): Promise<RunnableTrigger[]> {
	const account = await currentAccount();
	return runnableTriggers(await syncedFor(account), await localTriggersItem.getValue(), await pausedHereItem.getValue());
}

/**
 * Builds what conditions are judged against, asking the server only for what
 * they need. `problem` says why the account's side is unknown, when it is.
 */
async function conditionContext(triggers: readonly RunnableTrigger[], forTimer: boolean): Promise<{ context: ConditionContext; problem: string | null }> {
	const needs = mergeNeeds(triggers.map((trigger) => conditionNeeds(trigger.definition.conditions)));
	const account = await currentAccount();
	const now = new Date();
	const unknown: ConditionContext = { now, serverNowSeconds: Math.floor(now.getTime() / 1000), flow: undefined, today: undefined, bucketSeconds: () => undefined };
	if (!needs.flow && !needs.today && !needs.bucketTotals && !forTimer) return { context: unknown, problem: null };
	if (account == null) return { context: unknown, problem: "Not signed in to TimeHex." };

	const cache = await refreshCache({ flow: needs.flow || forTimer, today: needs.today, catalog: needs.bucketTotals });
	// A refresh that failed leaves the old values in place; trust them only when it worked.
	if (cache == null) return { context: unknown, problem: "Not signed in to TimeHex." };
	if (cache.error != null) return { context: unknown, problem: cache.error };

	const serverNow = serverNowSeconds(cache);
	let bucketSeconds: ConditionContext["bucketSeconds"] = () => undefined;
	if (needs.bucketTotals) {
		try {
			const api = apiFor(account);
			const today = todayIn(cache.timezone);
			const [totals, bounds] = await Promise.all([api.getBucketTotals(today), api.getDayBounds(today)]);
			const seconds = bucketSecondsToday(totals, cache.flow, bounds.DayStart, serverNow);
			bucketSeconds = (bucketId) => seconds.get(bucketId) ?? 0;
		} catch {
			bucketSeconds = () => undefined;
		}
	}

	return {
		context: {
			now,
			serverNowSeconds: serverNow,
			flow: cache.flow ?? undefined,
			today: cache.today ?? undefined,
			bucketSeconds,
		},
		problem: null,
	};
}

/** Tab actions per tab in the last few seconds, so two triggers cannot bounce a tab between them. */
const recentTabActions = new Map<number, number[]>();
const TAB_ACTION_WINDOW_MS = 10_000;
const TAB_ACTION_LIMIT = 3;

function allowTabAction(tabId: number, now: number): boolean {
	const recent = (recentTabActions.get(tabId) ?? []).filter((at) => now - at < TAB_ACTION_WINDOW_MS);
	if (recent.length >= TAB_ACTION_LIMIT) return false;
	recentTabActions.set(tabId, [...recent, now]);
	return true;
}

/**
 * Whether the tab still shows a page the trigger is for. Its conditions and
 * timer actions can take a moment (they may ask the server), and a tab
 * action must not land on a page the person has moved on to since.
 */
async function stillOnTriggerPage(trigger: RunnableTrigger, tabId: number): Promise<boolean> {
	const tab = await browser.tabs.get(tabId).catch(() => null);
	return tab != null && matchesTriggerUrl(trigger.definition.match, tab.url);
}

export type RunReport = { fired: string[]; skipped: string[]; errors: string[] };

/**
 * Runs the triggers that answer `events`: those listening for the event,
 * out of their cooldown and not snoozed, whose conditions hold. Returns what
 * happened, for logging and tests.
 */
export async function runTriggers(events: readonly TrackerEvent[]): Promise<RunReport> {
	const report: RunReport = { fired: [], skipped: [], errors: [] };
	if (events.length === 0) return report;

	const triggers = await loadRunnableTriggers();
	const runtime = await runtimeItem.getValue();
	const candidates = candidatesFor(events, triggers, runtime, Date.now());
	if (candidates.length === 0) return report;

	const hasTimerAction = candidates.some(({ trigger }) => trigger.definition.actions.some((action) => TIMER_ACTIONS.includes(action.type)));
	const { context, problem } = await conditionContext(candidates.map(({ trigger }) => trigger), hasTimerAction);
	const judged = candidates.map((candidate) => ({ candidate, verdict: evaluateCondition(candidate.trigger.definition.conditions, context) }));
	const firing = judged.filter(({ verdict }) => verdict === true).map(({ candidate }) => candidate);
	const activity: ActivityEntry[] = judged
		.filter(({ verdict }) => verdict !== true)
		.map(({ candidate, verdict }) => ({
			at: Date.now(),
			trigger: candidate.trigger.name,
			host: hostOf(candidate.event.url) || null,
			outcome: verdict === false ? "notMet" : "unknown",
			detail: verdict === false ? null : problem,
		}));
	if (firing.length === 0) {
		await recordActivity(activity);
		return report;
	}

	const now = Date.now();
	const latest = await runtimeItem.getValue();
	const lastFired = { ...latest.lastFired };
	for (const { trigger } of firing) lastFired[trigger.id] = now;
	await runtimeItem.setValue({ ...latest, lastFired: pruneLastFired(lastFired, now), snoozes: latest.snoozes.filter((snooze) => snooze.until > now) });

	const plan = planActions(firing);
	report.fired = [...new Set(firing.map(({ trigger }) => trigger.name))];
	const failures = new Map<string, string>();
	const account = await currentAccount();
	for (const step of plan) {
		try {
			const done = await perform(step, account);
			if (!done) report.skipped.push(`${step.trigger.name}: ${step.action.type}`);
		} catch (error) {
			if (error instanceof SignedOutError && account != null) await forgetAccount(account);
			report.errors.push(`${step.trigger.name}: ${describeError(error)}`);
			if (!failures.has(step.trigger.id)) failures.set(step.trigger.id, describeErrorInDetail(error));
		}
	}
	for (const { trigger, event } of firing) {
		const failure = failures.get(trigger.id);
		activity.push({ at: Date.now(), trigger: trigger.name, host: hostOf(event.url) || null, outcome: failure == null ? "fired" : "failed", detail: failure ?? null });
	}
	await recordActivity(activity);
	if (report.errors.length > 0) await notify("A trigger couldn't finish", report.errors[0]!);
	return report;
}

/** Drops cooldown records older than the longest cooldown, so the map does not grow forever. */
function pruneLastFired(lastFired: Record<string, number>, now: number): Record<string, number> {
	return Object.fromEntries(Object.entries(lastFired).filter(([, at]) => now - at < 24 * 60 * 60_000));
}

async function freshFlow(api: TimeHexApi): Promise<CurrentFlow> {
	const flow = await api.getCurrentFlow();
	await storeFlow(flow);
	return flow;
}

async function setLastStarted(update: RuntimeState["lastStarted"]): Promise<void> {
	const runtime = await runtimeItem.getValue();
	await runtimeItem.setValue({ ...runtime, lastStarted: update });
}

/** Carries out one action. Returns false when there was nothing to do (or no account to do it with). */
async function perform({ trigger, action, tabId, url, from }: PlannedAction, account: Account | null): Promise<boolean> {
	switch (action.type) {
		case "redirect":
			if (!(await stillOnTriggerPage(trigger, tabId)) || !allowTabAction(tabId, Date.now())) return false;
			await browser.tabs.update(tabId, { url: action.url });
			return true;

		case "pause": {
			if (!(await stillOnTriggerPage(trigger, tabId)) || !allowTabAction(tabId, Date.now())) return false;
			const query = new URLSearchParams({ trigger: trigger.id, name: trigger.name, url, continue: String(action.continueMinutes) });
			if (from != null) query.set("from", from);
			await browser.tabs.update(tabId, { url: `${browser.runtime.getURL("/pause.html")}?${query.toString()}` });
			return true;
		}

		case "closeTab":
			if (!(await stillOnTriggerPage(trigger, tabId)) || !allowTabAction(tabId, Date.now())) return false;
			await browser.tabs.remove(tabId);
			return true;

		case "notify":
			await notify(trigger.name, action.message);
			return true;

		default:
			break;
	}

	if (account == null) return false;
	await requireFittingServer(account);
	const api = apiFor(account);

	switch (action.type) {
		case "startTimer": {
			const flow = await freshFlow(api);
			if (flow.IsRunning && flow.TimeBucketId === action.bucketId) return false;
			if (flow.IsRunning && action.whenRunning === "keep") return false;
			const result = await api.startFlow({
				timeBucketId: action.bucketId,
				newTags: action.tagIds.length > 0 ? action.tagIds : undefined,
				description: action.description.length > 0 ? action.description : undefined,
				expectedStartTime: flow.IsRunning ? flow.StartTime : null,
			});
			if (!result.Success) throw new Error(result.Message);
			const started = await freshFlow(api);
			// Only a timer in this bucket can be the one just started; another
			// client may have switched it in between, and that one is theirs.
			if (started.IsRunning && started.StartTime != null && started.TimeBucketId === action.bucketId) {
				await setLastStarted({
					triggerId: trigger.id,
					startedStartTime: started.StartTime,
					previous: flow.IsRunning && flow.TimeBucketId != null
						? { bucketId: flow.TimeBucketId, tagIds: flow.Tags, description: flow.Description }
						: null,
					at: Date.now(),
				});
			}
			return true;
		}

		case "stopTimer": {
			const flow = await freshFlow(api);
			if (!flow.IsRunning) return false;
			if (action.bucketIds.length > 0 && (flow.TimeBucketId == null || !action.bucketIds.includes(flow.TimeBucketId))) return false;
			const result = await api.stopFlow({ expectedStartTime: flow.StartTime });
			if (!result.Success) return false;
			await freshFlow(api);
			return true;
		}

		case "restoreTimer": {
			const { lastStarted } = await runtimeItem.getValue();
			if (lastStarted == null) return false;
			const flow = await freshFlow(api);
			// Changed by hand (or on another device) since the trigger started it: leave it alone.
			if (!flow.IsRunning || flow.StartTime !== lastStarted.startedStartTime) {
				await setLastStarted(null);
				return false;
			}
			// Kept until the server has answered, so a request lost on the way
			// (offline, say) leaves the next restore able to try again.
			const result = lastStarted.previous == null
				? await api.stopFlow({ expectedStartTime: flow.StartTime })
				: await api.startFlow({
					timeBucketId: lastStarted.previous.bucketId,
					newTags: lastStarted.previous.tagIds.length > 0 ? lastStarted.previous.tagIds : undefined,
					description: lastStarted.previous.description ?? undefined,
					expectedStartTime: flow.StartTime,
				});
			await setLastStarted(null);
			if (!result.Success) return false;
			await freshFlow(api);
			return true;
		}

		case "addTag": {
			const cache = await readCache(account);
			const flow = cache.flow != null && Date.now() - cache.flowAt < 5_000 ? cache.flow : await freshFlow(api);
			if (!flow.IsRunning || flow.Tags.includes(action.tagId)) return false;
			const result = await api.addTagToFlow(action.tagId);
			if (!result.Success) throw new Error(result.Message);
			await freshFlow(api);
			return true;
		}
	}
	return false;
}

/** A system notification where the browser has them and the person allows them; otherwise nothing. */
export async function notify(title: string, message: string): Promise<void> {
	const settings = await getSettings();
	if (!settings.notifications) return;
	const notifications = (browser as unknown as { notifications?: typeof browser.notifications }).notifications;
	if (notifications?.create == null) {
		await flagOnBadge(`${title}: ${message}`);
		return;
	}
	try {
		await notifications.create({
			type: "basic",
			iconUrl: browser.runtime.getURL("/icon/128.png"),
			title,
			message,
		});
	} catch {
		// Notifications switched off at the system level.
	}
}
