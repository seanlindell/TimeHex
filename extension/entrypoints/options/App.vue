<template>
	<div class="mx-auto flex max-w-3xl flex-col gap-6 p-4 sm:p-8">
		<header class="flex items-center gap-3">
			<img src="/icon/48.png" alt="" class="size-8" >
			<h1 class="text-2xl font-bold"><span class="text-brand">Time</span>Hex <span class="font-normal muted">for the browser</span></h1>
		</header>

		<nav aria-label="Settings sections">
			<ul class="flex gap-1 border-b border-neutral-200 dark:border-neutral-700">
				<li v-for="tab in TABS" :key="tab.id">
					<a
						:href="`#${tab.id}`"
						class="inline-block border-b-2 px-3 py-2 text-sm font-medium"
						:class="section === tab.id ? 'border-emerald-700 text-brand' : 'border-transparent muted hover:text-neutral-900 dark:hover:text-neutral-100'"
						:aria-current="section === tab.id ? 'page' : undefined"
					>{{ tab.label }}</a>
				</li>
			</ul>
		</nav>

		<main>
			<AccountPanel v-if="section === 'account'" />

			<template v-else-if="section === 'triggers'">
				<TriggerEditor
					v-if="editing"
					:key="editing.key"
					:original="editing.original"
					:start="editing.start"
					:catalog="catalog"
					:signed-in="signedIn"
					@close="editing = null"
					@saved="onSaved"
				/>

				<section v-else class="flex flex-col gap-6" aria-labelledby="triggers-heading">
					<div class="flex flex-wrap items-end gap-2">
						<h2 id="triggers-heading" class="me-auto text-lg font-semibold">Triggers</h2>
						<div>
							<label class="sr-only" for="template">Start from</label>
							<select id="template" v-model="templateId" class="field w-auto">
								<option v-for="template in TEMPLATES" :key="template.id" :value="template.id">{{ template.label }}</option>
							</select>
						</div>
						<button type="button" class="btn-primary" @click="create"><Plus class="size-4" aria-hidden="true" />New trigger</button>
					</div>
					<p class="muted -mt-4 text-sm">{{ TEMPLATES.find((template) => template.id === templateId)?.description }}</p>
					<!-- Chrome's Limited Use rules want this said in the extension itself, not only in the privacy policy. -->
					<p class="text-sm">
						While a trigger is on, TimeHex reads the address of every page you open to check it against your triggers. It does
						this in your browser and never sends those addresses to your TimeHex server.
					</p>

					<div v-if="message" role="alert" class="alert-error">{{ message }}</div>
					<div v-if="notice" role="status" class="alert-info">{{ notice }}</div>

					<TriggerList
						v-if="signedIn"
						title="In your account"
						description="Run in every browser signed in to your account. Pause one here to keep it off in this browser only."
						empty="None yet."
						:items="lists.synced"
						:names="names"
						:busy="busy"
						@toggle="toggle"
						@pause-here="pauseHere"
						@move="move"
						@edit="edit"
						@duplicate="duplicate"
						@remove="remove"
					/>
					<TriggerList
						title="In this browser only"
						description="Never leave this browser. They can redirect, pause or close pages without an account; timer actions need one."
						empty="None yet."
						:items="lists.local"
						:names="names"
						:busy="busy"
						@toggle="toggle"
						@move="move"
						@edit="edit"
						@duplicate="duplicate"
						@remove="remove"
					/>

					<ActivityList :clock-format="catalog.clockFormat" />

					<section class="card flex flex-col gap-3" aria-labelledby="transfer-heading">
						<h3 id="transfer-heading" class="font-semibold">Import and export</h3>
						<div class="flex flex-wrap gap-2">
							<button type="button" class="btn-outline" :disabled="lists.synced.length + lists.local.length === 0" @click="download">
								<Download class="size-4" aria-hidden="true" />Export all
							</button>
							<label class="btn-outline">
								<Upload class="size-4" aria-hidden="true" />Import…
								<input type="file" accept="application/json,.json" class="sr-only" @change="upload" >
							</label>
						</div>
						<div>
							<label class="label" for="import-scope">Imported triggers go</label>
							<select id="import-scope" v-model="importScope" class="field w-auto">
								<option value="synced" :disabled="!signedIn">In my account</option>
								<option value="local">In this browser only</option>
							</select>
						</div>
					</section>
				</section>
			</template>

			<section v-else class="flex flex-col gap-4" aria-labelledby="settings-heading">
				<h2 id="settings-heading" class="text-lg font-semibold">Settings</h2>
				<label class="flex cursor-pointer items-center gap-2 text-sm">
					<input v-model="settings.showBadge" type="checkbox" @change="saveSettings" >Show the running timer's bucket on the toolbar icon
				</label>
				<label class="flex cursor-pointer items-center gap-2 text-sm">
					<input v-model="settings.notifications" type="checkbox" @change="saveSettings" >Allow notifications from triggers
				</label>
				<div>
					<label class="label" for="default-scope">New triggers are kept</label>
					<select id="default-scope" v-model="settings.defaultScope" class="field w-auto" @change="saveSettings">
						<option value="synced">In my account</option>
						<option value="local">In this browser only</option>
					</select>
				</div>
			</section>
		</main>
	</div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { Download, Plus, Upload } from "@lucide/vue";
import AccountPanel from "../../components/AccountPanel.vue";
import ActivityList from "../../components/ActivityList.vue";
import TriggerEditor from "../../components/TriggerEditor.vue";
import TriggerList from "../../components/TriggerList.vue";
import { apiFor, currentAccount, readCache } from "../../lib/account";
import { cloneDefinition, TEMPLATES, type Catalog } from "../../lib/editor";
import type { Names } from "../../lib/format";
import {
	accountItem,
	DEFAULT_SETTINGS,
	getSettings,
	localTriggersItem,
	pausedHereItem,
	settingsItem,
	syncedTriggersItem,
	type Account,
	type Settings,
} from "../../lib/storage";
import {
	deleteTrigger,
	exportTriggers,
	importTriggers,
	listTriggers,
	moveTrigger,
	parseTriggerImport,
	setPausedHere,
	setTriggerEnabled,
	syncTriggers,
	TriggerSaveError,
	type TriggerItem,
	type TriggerScope,
} from "../../lib/triggers";
import type { TriggerDefinition } from "../../../shared/triggers/definition";
import { chosenHourCycle, DEFAULT_CLOCK_FORMAT, formatWallClock, isClockFormat } from "../../../shared/utils/clockFormat";

type Section = "account" | "triggers" | "settings";
const TABS: { id: Section; label: string }[] = [
	{ id: "triggers", label: "Triggers" },
	{ id: "account", label: "Account" },
	{ id: "settings", label: "Settings" },
];

function sectionFromHash(): Section {
	const hash = location.hash.replace("#", "");
	return TABS.some((tab) => tab.id === hash) ? (hash as Section) : "triggers";
}

const section = ref<Section>(sectionFromHash());
const account = ref<Account | null>(null);
const signedIn = computed(() => account.value != null);
const lists = reactive<{ synced: TriggerItem[]; local: TriggerItem[] }>({ synced: [], local: [] });
const catalog = reactive<Catalog>({ buckets: [], tags: [], goals: [], clockFormat: DEFAULT_CLOCK_FORMAT });
const settings = reactive<Settings>({ ...DEFAULT_SETTINGS });
const busy = ref(false);
const message = ref<string | null>(null);
const notice = ref<string | null>(null);
const templateId = ref("blank");
const importScope = ref<TriggerScope>("synced");
const editing = ref<{ key: number; original: TriggerItem | null; start: { name: string; definition: TriggerDefinition; scope: TriggerScope } } | null>(null);
let editKey = 0;

function nameFrom(list: { Id: number; Name: string }[], kind: string) {
	return (id: number) => list.find((item) => item.Id === id)?.Name ?? `${kind} #${id}`;
}
const names = computed<Names>(() => ({
	bucket: nameFrom(catalog.buckets, "bucket"),
	tag: nameFrom(catalog.tags, "tag"),
	goal: nameFrom(catalog.goals, "goal"),
	time: (value) => formatWallClock(value, chosenHourCycle(catalog.clockFormat) ?? "h23"),
}));

async function loadLists() {
	const loaded = await listTriggers();
	lists.synced = loaded.synced;
	lists.local = loaded.local;
}

async function loadCatalog() {
	const wasSignedIn = account.value != null;
	account.value = await currentAccount();
	if (account.value == null) {
		Object.assign(catalog, { buckets: [], tags: [], goals: [], clockFormat: DEFAULT_CLOCK_FORMAT });
		importScope.value = "local";
		return;
	}
	// Signing in on this page: imports go where new triggers go, as they would had the page opened signed in.
	if (!wasSignedIn) importScope.value = settings.defaultScope;
	const cache = await readCache(account.value);
	catalog.buckets = cache.buckets;
	catalog.tags = cache.tags;
	catalog.clockFormat = cache.clockFormat;
	try {
		const api = apiFor(account.value);
		const [buckets, tags, goals, accountSettings] = await Promise.all([api.getBuckets(), api.getTags(), api.getGoals(), api.getAccountSettings()]);
		catalog.buckets = buckets.filter((bucket) => !bucket.Deleted);
		catalog.tags = tags;
		catalog.goals = goals;
		catalog.clockFormat = isClockFormat(accountSettings?.ClockFormat) ? accountSettings.ClockFormat : DEFAULT_CLOCK_FORMAT;
	} catch {
		// Offline: the cached buckets and tags will do; goals stay empty.
	}
}

async function act(work: () => Promise<unknown>, success?: string) {
	busy.value = true;
	message.value = null;
	notice.value = null;
	try {
		await work();
		if (success) notice.value = success;
	} catch (error) {
		message.value = error instanceof TriggerSaveError ? error.message : "That didn't work. Try again.";
	} finally {
		busy.value = false;
		await loadLists();
	}
}

function create() {
	const template = TEMPLATES.find((candidate) => candidate.id === templateId.value) ?? TEMPLATES[0]!;
	const built = template.build(catalog, account.value?.server ?? null);
	editing.value = { key: ++editKey, original: null, start: { ...built, scope: signedIn.value ? settings.defaultScope : "local" } };
}

function edit(item: TriggerItem) {
	editing.value = { key: ++editKey, original: item, start: { name: item.name, definition: cloneDefinition(item.definition), scope: item.scope } };
}

function duplicate(item: TriggerItem) {
	editing.value = { key: ++editKey, original: null, start: { name: `${item.name} (copy)`, definition: cloneDefinition(item.definition), scope: item.scope } };
}

async function onSaved() {
	editing.value = null;
	await loadLists();
}

const toggle = (item: TriggerItem, enabled: boolean) => act(() => setTriggerEnabled(item, enabled));
const pauseHere = (item: TriggerItem, paused: boolean) => act(() => setPausedHere(item.id, paused));
const move = (item: TriggerItem, direction: -1 | 1) => act(() => moveTrigger(item, direction));
function remove(item: TriggerItem) {
	if (!confirm(`Delete “${item.name}”${item.scope === "synced" ? " from every browser" : ""}?`)) return;
	void act(() => deleteTrigger(item));
}

function download() {
	const blob = new Blob([exportTriggers([...lists.synced, ...lists.local])], { type: "application/json" });
	const link = document.createElement("a");
	link.href = URL.createObjectURL(blob);
	link.download = "timehex-triggers.json";
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function upload(event: Event) {
	const input = event.target as HTMLInputElement;
	const file = input.files?.[0];
	input.value = "";
	if (file == null) return;
	const text = await file.text();
	await act(async () => {
		const triggers = parseTriggerImport(text);
		await importTriggers(triggers, importScope.value);
		notice.value = `Imported ${triggers.length} trigger${triggers.length === 1 ? "" : "s"}.`;
	});
}

async function saveSettings() {
	await settingsItem.setValue({ ...settings });
}

function onHash() {
	section.value = sectionFromHash();
}

const unwatch: Array<() => void> = [];
onMounted(async () => {
	window.addEventListener("hashchange", onHash);
	Object.assign(settings, await getSettings());
	await Promise.all([loadCatalog(), loadLists()]);
	if (signedIn.value) {
		await syncTriggers();
		await loadLists();
	}
	unwatch.push(syncedTriggersItem.watch(() => void loadLists()));
	unwatch.push(localTriggersItem.watch(() => void loadLists()));
	unwatch.push(pausedHereItem.watch(() => void loadLists()));
	unwatch.push(accountItem.watch(async () => {
		await loadCatalog();
		await loadLists();
	}));
});
onUnmounted(() => {
	window.removeEventListener("hashchange", onHash);
	unwatch.forEach((stop) => stop());
});

watch(section, (value) => {
	if (location.hash !== `#${value}`) history.replaceState(null, "", `#${value}`);
});
</script>
