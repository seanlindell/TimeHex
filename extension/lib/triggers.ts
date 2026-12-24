import {
	MAX_SYNCED_TRIGGERS,
	normalizeTriggerDefinition,
	normalizeTriggerName,
	parseTriggerId,
	TriggerDefinitionError,
	type TriggerDefinition,
} from "../../shared/triggers/definition";
import { describeError, SignedOutError, type BrowserTriggerView } from "./api";
import { apiFor, currentAccount, forgetAccount } from "./account";
import { localTriggersItem, pausedHereItem, syncedTriggersItem, type Account, type LocalTrigger } from "./storage";

/**
 * Where triggers live, and the edits the settings page makes to them.
 *
 * A trigger is either **synced** — kept in the account (`/api/trigger/*`),
 * so every browser signed in to it runs the trigger — or **local**, kept in
 * this browser's storage and never sent anywhere. Either can be moved to the
 * other; the id stays the same. A synced trigger can also be paused in this
 * browser alone (`pausedHere`), for a rule that suits the work laptop but
 * not the home one.
 *
 * The browser keeps a copy of the synced list so triggers keep working
 * offline; edits to synced triggers go to the server first and need it.
 */

export type TriggerScope = "synced" | "local";

export type TriggerItem = {
	id: string;
	name: string;
	enabled: boolean;
	position: number;
	scope: TriggerScope;
	definition: TriggerDefinition;
	updatedAt: number;
	pausedHere: boolean;
};

export class TriggerSaveError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "TriggerSaveError";
	}
}

function fromView(view: BrowserTriggerView | LocalTrigger, scope: TriggerScope, paused: Set<string>): TriggerItem {
	return {
		id: view.Id,
		name: view.Name,
		enabled: view.Enabled,
		position: view.Position,
		scope,
		definition: view.Definition,
		updatedAt: view.UpdatedAt,
		pausedHere: scope === "synced" && paused.has(view.Id),
	};
}

/** The synced copy for this account, or none when it came from another server. */
export async function syncedFor(account: Account | null): Promise<BrowserTriggerView[]> {
	const synced = await syncedTriggersItem.getValue();
	return account != null && synced != null && synced.server === account.server ? synced.triggers : [];
}

export async function listTriggers(): Promise<{ synced: TriggerItem[]; local: TriggerItem[] }> {
	const account = await currentAccount();
	const paused = new Set(await pausedHereItem.getValue());
	const byPosition = (a: TriggerItem, b: TriggerItem) => a.position - b.position;
	return {
		synced: (await syncedFor(account)).map((view) => fromView(view, "synced", paused)).sort(byPosition),
		local: (await localTriggersItem.getValue()).map((view) => fromView(view, "local", paused)).sort(byPosition),
	};
}

async function requireAccount(): Promise<Account> {
	const account = await currentAccount();
	if (account == null) throw new TriggerSaveError("Sign in to TimeHex to keep triggers in your account.");
	return account;
}

/** Runs a call to the server, turning its failures into a message for the settings page. */
async function onServer<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (error) {
		if (error instanceof TriggerSaveError) throw error;
		if (error instanceof SignedOutError) await forgetAccount();
		throw new TriggerSaveError(describeError(error));
	}
}

/** Whether the browser is still signed in with `account`: an answer for one account must not land in another's copy. */
async function stillSignedInAs(account: Account): Promise<boolean> {
	const latest = await currentAccount();
	return latest?.server === account.server && latest.apiKey === account.apiKey;
}

async function writeSynced(account: Account, update: (triggers: BrowserTriggerView[]) => BrowserTriggerView[]): Promise<void> {
	if (!(await stillSignedInAs(account))) return;
	const current = await syncedFor(account);
	await syncedTriggersItem.setValue({ server: account.server, triggers: update(current), fetchedAt: Date.now() });
}

function upsert(triggers: BrowserTriggerView[], trigger: BrowserTriggerView): BrowserTriggerView[] {
	return [...triggers.filter((candidate) => candidate.Id !== trigger.Id), trigger];
}

/** Fetches the account's triggers into the browser's copy. Returns false when signed out or offline. */
export async function syncTriggers(): Promise<boolean> {
	const account = await currentAccount();
	if (account == null) return false;
	const askedAt = Date.now();
	try {
		const triggers = await apiFor(account).getTriggers();
		if (!(await stillSignedInAs(account))) return false;
		// A save written while the list was on its way is newer than the list.
		const copy = await syncedTriggersItem.getValue();
		if (copy != null && copy.server === account.server && copy.fetchedAt > askedAt) return false;
		await syncedTriggersItem.setValue({ server: account.server, triggers, fetchedAt: askedAt });
		return true;
	} catch (error) {
		if (error instanceof SignedOutError) await forgetAccount();
		return false;
	}
}

export type TriggerDraft = {
	/** Absent for a new trigger. */
	id?: string;
	name: string;
	enabled: boolean;
	scope: TriggerScope;
	definition: unknown;
};

function validate(draft: TriggerDraft): { name: string; definition: TriggerDefinition } {
	try {
		return { name: normalizeTriggerName(draft.name), definition: normalizeTriggerDefinition(draft.definition) };
	} catch (error) {
		if (error instanceof TriggerDefinitionError) throw new TriggerSaveError(error.message);
		throw error;
	}
}

async function saveLocal(id: string, name: string, enabled: boolean, definition: TriggerDefinition): Promise<void> {
	const triggers = await localTriggersItem.getValue();
	const existing = triggers.find((trigger) => trigger.Id === id);
	const now = Date.now();
	const saved: LocalTrigger = {
		Id: id,
		Name: name,
		Enabled: enabled,
		Position: existing?.Position ?? Math.max(-1, ...triggers.map((trigger) => trigger.Position)) + 1,
		Definition: definition,
		CreatedAt: existing?.CreatedAt ?? now,
		UpdatedAt: Math.max(now, (existing?.UpdatedAt ?? 0) + 1),
	};
	await localTriggersItem.setValue([...triggers.filter((trigger) => trigger.Id !== id), saved]);
}

async function createSynced(account: Account, id: string, name: string, enabled: boolean, definition: TriggerDefinition): Promise<void> {
	const result = await onServer(() => apiFor(account).createTrigger({ id, name, enabled, definition }));
	if (!result.Success || result.ResponseObject.Trigger == null) {
		throw new TriggerSaveError(result.ResponseObject?.Refusal === "limit"
			? `Your account can keep at most ${MAX_SYNCED_TRIGGERS} triggers. Keep this one in this browser instead.`
			: result.Message);
	}
	const trigger = result.ResponseObject.Trigger;
	await writeSynced(account, (triggers) => upsert(triggers, trigger));
}

async function deleteSynced(account: Account, id: string): Promise<void> {
	const result = await onServer(() => apiFor(account).deleteTrigger(id));
	// Already gone from the account is as good as deleted.
	if (!result.Success && !/no trigger/i.test(result.Message)) throw new TriggerSaveError(result.Message);
	await writeSynced(account, (triggers) => triggers.filter((trigger) => trigger.Id !== id));
	await pausedHereItem.setValue((await pausedHereItem.getValue()).filter((paused) => paused !== id));
}

/**
 * Saves a new or edited trigger, in the scope the draft names. When an edit
 * moves it to the other scope it is written there first and removed from the
 * old one afterwards, so a failure part-way leaves two copies, never none.
 */
export async function saveTrigger(draft: TriggerDraft, original: TriggerItem | null): Promise<string> {
	const { name, definition } = validate(draft);
	const id = original?.id ?? (draft.id == null ? crypto.randomUUID() : parseTriggerId(draft.id));
	if (id == null) throw new TriggerSaveError("The trigger's id isn't valid.");

	if (draft.scope === "local") {
		await saveLocal(id, name, draft.enabled, definition);
		if (original?.scope === "synced") await deleteSynced(await requireAccount(), id);
		return id;
	}

	const account = await requireAccount();
	if (original?.scope === "synced") {
		const result = await onServer(() => apiFor(account).editTrigger({
			id,
			name,
			enabled: draft.enabled,
			definition,
			expectedUpdatedAt: original.updatedAt,
		}));
		const trigger = result.ResponseObject?.Trigger;
		if (trigger != null) await writeSynced(account, (triggers) => upsert(triggers, trigger));
		if (!result.Success) {
			if (result.ResponseObject?.Refusal === "not_found") await writeSynced(account, (triggers) => triggers.filter((t) => t.Id !== id));
			throw new TriggerSaveError(result.ResponseObject?.Refusal === "conflict"
				? "This trigger was changed in another browser while you edited it. The list now shows that version; make your change again."
				: result.Message);
		}
		return id;
	}

	await createSynced(account, id, name, draft.enabled, definition);
	if (original?.scope === "local") await deleteLocal(id);
	return id;
}

async function deleteLocal(id: string): Promise<void> {
	await localTriggersItem.setValue((await localTriggersItem.getValue()).filter((trigger) => trigger.Id !== id));
}

export async function deleteTrigger(item: TriggerItem): Promise<void> {
	if (item.scope === "local") await deleteLocal(item.id);
	else await deleteSynced(await requireAccount(), item.id);
}

export async function setTriggerEnabled(item: TriggerItem, enabled: boolean): Promise<void> {
	await saveTrigger({ name: item.name, enabled, scope: item.scope, definition: item.definition }, item);
}

export async function setPausedHere(id: string, paused: boolean): Promise<void> {
	const current = (await pausedHereItem.getValue()).filter((candidate) => candidate !== id);
	await pausedHereItem.setValue(paused ? [...current, id] : current);
}

/** Moves a trigger one place up (-1) or down (1) within its list. */
export async function moveTrigger(item: TriggerItem, direction: -1 | 1): Promise<void> {
	const lists = await listTriggers();
	const list = item.scope === "local" ? lists.local : lists.synced;
	const index = list.findIndex((candidate) => candidate.id === item.id);
	const target = index + direction;
	if (index < 0 || target < 0 || target >= list.length) return;
	const order = list.map((candidate) => candidate.id);
	[order[index], order[target]] = [order[target]!, order[index]!];

	if (item.scope === "local") {
		const triggers = await localTriggersItem.getValue();
		await localTriggersItem.setValue(triggers.map((trigger) => ({ ...trigger, Position: order.indexOf(trigger.Id) })));
		return;
	}

	const account = await requireAccount();
	const result = await onServer(() => apiFor(account).reorderTriggers(order));
	if (!result.Success) {
		await syncTriggers();
		throw new TriggerSaveError("The list changed in another browser. It has been refreshed; try again.");
	}
	await writeSynced(account, (triggers) => triggers.map((trigger) => ({ ...trigger, Position: order.indexOf(trigger.Id) })));
}

/** The file `exportTriggers` writes and `parseTriggerImport` reads. */
export const EXPORT_FORMAT = "timehex-triggers";

export function exportTriggers(items: readonly TriggerItem[]): string {
	return JSON.stringify({
		format: EXPORT_FORMAT,
		version: 1,
		triggers: items.map((item) => ({ name: item.name, enabled: item.enabled, definition: item.definition })),
	}, null, 2);
}

export type ImportedTrigger = { name: string; enabled: boolean; definition: TriggerDefinition };

/**
 * Reads an export. Every trigger is validated as if typed into the editor;
 * the import is refused as a whole, naming the first bad trigger, rather
 * than half-applied.
 */
export function parseTriggerImport(text: string): ImportedTrigger[] {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new TriggerSaveError("That file isn't a TimeHex triggers export.");
	}
	const file = data as { format?: unknown; triggers?: unknown };
	if (file == null || typeof file !== "object" || file.format !== EXPORT_FORMAT || !Array.isArray(file.triggers)) {
		throw new TriggerSaveError("That file isn't a TimeHex triggers export.");
	}
	if (file.triggers.length > 500) throw new TriggerSaveError("That file has more than 500 triggers.");

	return file.triggers.map((raw: unknown, index: number) => {
		const trigger = (raw ?? {}) as { name?: unknown; enabled?: unknown; definition?: unknown };
		try {
			return {
				name: normalizeTriggerName(trigger.name),
				enabled: trigger.enabled !== false,
				definition: normalizeTriggerDefinition(trigger.definition),
			};
		} catch (error) {
			if (error instanceof TriggerDefinitionError) throw new TriggerSaveError(`Trigger ${index + 1}: ${error.message}`);
			throw error;
		}
	});
}

export async function importTriggers(triggers: readonly ImportedTrigger[], scope: TriggerScope): Promise<void> {
	for (const trigger of triggers) {
		await saveTrigger({ ...trigger, scope }, null);
	}
}
