<template>
	<div class="flex w-[360px] max-w-full flex-col gap-3 p-3">
		<header class="flex items-center gap-2">
			<img src="/icon/32.png" alt="" class="size-5" >
			<h1 class="flex-1 text-base font-bold"><span class="text-brand">Time</span>Hex</h1>
			<button type="button" class="btn-icon" aria-label="Refresh" :disabled="busy" @click="refresh(true)">
				<RefreshCw class="size-4" :class="{ 'animate-spin motion-reduce:animate-none': busy }" aria-hidden="true" />
			</button>
			<button type="button" class="btn-icon" aria-label="Settings and triggers" @click="openOptions()">
				<Settings class="size-4" aria-hidden="true" />
			</button>
		</header>

		<main class="flex flex-col gap-3">
			<template v-if="!loaded">
				<p class="muted text-sm">Loading…</p>
			</template>

			<section v-else-if="account == null" class="card flex flex-col gap-2" aria-labelledby="connect-heading">
				<h2 id="connect-heading" class="text-sm font-semibold">Connect TimeHex</h2>
				<p class="muted text-sm">
					Sign in to see your timer and goals here, and to let triggers start and stop timers. Triggers kept in this browser
					that only redirect or pause pages work without an account.
				</p>
				<button type="button" class="btn-primary self-start" @click="openOptions('account')">Sign in</button>
			</section>

			<template v-else>
				<div v-if="message" role="alert" class="alert-error">{{ message }}</div>

				<section class="card flex flex-col gap-3" aria-labelledby="timer-heading">
					<h2 id="timer-heading" class="sr-only">Timer</h2>
					<div v-if="flow?.IsRunning" class="flex items-start gap-3">
						<span class="mt-1 h-10 w-1.5 shrink-0 rounded-full" :style="{ backgroundColor: bucketColor }" aria-hidden="true" />
						<div class="min-w-0 flex-1">
							<p class="truncate font-semibold">{{ flow.TimeBucketName }}</p>
							<p class="muted font-mono text-xs">{{ flow.TimeBucketCode }}</p>
							<p v-if="flow.Description" class="muted truncate text-xs">{{ flow.Description }}</p>
						</div>
						<p class="text-2xl font-semibold tabular-nums" aria-label="Running for">{{ formatClock(elapsed) }}</p>
					</div>
					<p v-else class="muted text-sm">No timer is running.</p>

					<ul v-if="flow?.IsRunning && flowTags.length > 0" class="flex flex-wrap gap-1" aria-label="Tags">
						<li v-for="tag in flowTags" :key="tag.Id" class="inline-flex items-center gap-1 rounded-full border border-neutral-300 px-2 py-0.5 text-xs dark:border-neutral-600">
							<ColorDot :color="tag.Color" />{{ tag.Name }}
						</li>
					</ul>

					<div class="flex flex-wrap gap-2">
						<button v-if="flow?.IsRunning" type="button" class="btn-outline" :disabled="busy" @click="stop">
							<Square class="size-4" aria-hidden="true" />Stop
						</button>
						<button type="button" class="btn-primary" :disabled="busy" :aria-expanded="panel === 'buckets'" @click="toggle('buckets')">
							<component :is="flow?.IsRunning ? ArrowLeftRight : Play" class="size-4" aria-hidden="true" />{{ flow?.IsRunning ? "Switch" : "Start" }}
						</button>
						<button v-if="flow?.IsRunning" type="button" class="btn-outline" :disabled="busy" :aria-expanded="panel === 'tags'" @click="toggle('tags')">
							<TagIcon class="size-4" aria-hidden="true" />Tag
						</button>
					</div>

					<ItemPicker v-if="panel === 'buckets'" :items="bucketItems" label="Find a bucket" :action-label="flow?.IsRunning ? 'Switch to' : 'Start'" @pick="start" />
					<div v-if="panel === 'tags'" class="flex flex-col gap-2">
						<ItemPicker :items="tagItems" label="Find a tag" action-label="Add tag" @pick="addTag" />
						<button v-if="flowTags.length > 0" type="button" class="btn-outline self-start" :disabled="busy" @click="clearTags">Remove all tags</button>
					</div>
				</section>

				<section class="card">
					<GoalList :what-next="whatNext" />
				</section>
			</template>
		</main>

		<footer class="flex items-center justify-between text-sm">
			<span class="muted">{{ triggerSummary }}</span>
			<button type="button" class="cursor-pointer text-brand underline-offset-2 hover:underline" @click="openOptions('triggers')">Manage triggers</button>
		</footer>
	</div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { ArrowLeftRight, Play, RefreshCw, Settings, Square, Tag as TagIcon } from "@lucide/vue";
import { browser } from "wxt/browser";
import ColorDot from "../../components/ColorDot.vue";
import GoalList from "../../components/GoalList.vue";
import ItemPicker, { type PickerItem } from "../../components/ItemPicker.vue";
import { apiFor, currentAccount, forgetAccount, readCache, refreshCache, serverNowSeconds, storeFlow } from "../../lib/account";
import { describeError, SignedOutError, type ActionResult } from "../../lib/api";
import { formatClock } from "../../lib/format";
import { loadRunnableTriggers } from "../../lib/runner";
import { syncTriggers } from "../../lib/triggers";
import { accountItem, cacheItem, type Account, type AccountCache } from "../../lib/storage";

const loaded = ref(false);
const account = ref<Account | null>(null);
const cache = ref<AccountCache | null>(null);
const busy = ref(false);
const message = ref<string | null>(null);
const panel = ref<"buckets" | "tags" | null>(null);
const now = ref(Date.now());
const triggerCount = ref(0);

const flow = computed(() => cache.value?.flow ?? null);
const whatNext = computed(() => cache.value?.whatNext ?? null);
const bucketColor = computed(() => {
	const color = flow.value?.TimeBucketColor;
	return color != null && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : "#a3a3a3";
});
const elapsed = computed(() => {
	const start = flow.value?.StartTime;
	return start == null ? 0 : serverNowSeconds(cache.value, now.value) - start;
});
const flowTags = computed(() => {
	const ids = new Set(flow.value?.Tags ?? []);
	return (cache.value?.tags ?? []).filter((tag) => ids.has(tag.Id));
});

/** Buckets for the picker, the "what next" suggestions first. */
const bucketItems = computed<PickerItem[]>(() => {
	const buckets = (cache.value?.buckets ?? []).filter((bucket) => bucket.Id !== flow.value?.TimeBucketId);
	const rank = new Map((whatNext.value?.Suggestions ?? []).slice(0, 3).map((suggestion, index) => [suggestion.BucketId, index]));
	return buckets
		.map((bucket) => ({ ...bucket, Note: rank.has(bucket.Id) ? "Suggested" : undefined }))
		.sort((a, b) => (rank.get(a.Id) ?? 99) - (rank.get(b.Id) ?? 99));
});
const tagItems = computed<PickerItem[]>(() => {
	const ids = new Set(flow.value?.Tags ?? []);
	return (cache.value?.tags ?? []).filter((tag) => !ids.has(tag.Id));
});
const triggerSummary = computed(() => triggerCount.value === 1 ? "1 trigger on" : `${triggerCount.value} triggers on`);

async function load(): Promise<void> {
	account.value = await currentAccount();
	cache.value = account.value == null ? null : await readCache(account.value);
	triggerCount.value = (await loadRunnableTriggers()).length;
	loaded.value = true;
}

/**
 * Reads the timer, goals and catalog again. Pressing Refresh (`force`) also
 * fetches the account's triggers, so one just added in another browser runs
 * here without waiting for the next scheduled sync.
 */
async function refresh(force = false): Promise<void> {
	if (account.value == null) return;
	busy.value = true;
	try {
		const [fresh] = await Promise.all([
			refreshCache({ flow: true, whatNext: true, catalog: true, force }),
			force ? syncTriggers() : Promise.resolve(false),
		]);
		account.value = await currentAccount();
		cache.value = fresh;
		message.value = fresh?.error ?? null;
		if (force) triggerCount.value = (await loadRunnableTriggers()).length;
	} finally {
		busy.value = false;
	}
}

/** Runs a timer change, then reads the timer back; a refusal means it changed elsewhere. */
async function change(action: () => Promise<ActionResult<null>>): Promise<void> {
	const current = await currentAccount();
	if (current == null) return;
	busy.value = true;
	message.value = null;
	let failure: string | null = null;
	try {
		const result = await action();
		if (!result.Success) failure = "The timer changed somewhere else. This shows it as it is now.";
		const api = apiFor(current);
		const fresh = await api.getCurrentFlow();
		await storeFlow(fresh);
		panel.value = null;
	} catch (error) {
		if (error instanceof SignedOutError) await forgetAccount(current);
		failure = describeError(error);
	} finally {
		busy.value = false;
	}
	await refresh();
	// The refresh shows its own problem, if any; why the click did nothing matters more.
	if (failure != null) message.value = failure;
}

function apiNow() {
	return account.value == null ? null : apiFor(account.value);
}

function start(bucketId: number) {
	const api = apiNow();
	if (api == null) return;
	void change(() => api.startFlow({
		timeBucketId: bucketId,
		expectedStartTime: flow.value?.IsRunning ? flow.value.StartTime : null,
	}));
}

function stop() {
	const api = apiNow();
	if (api == null) return;
	void change(() => api.stopFlow({ expectedStartTime: flow.value?.StartTime ?? null }));
}

function addTag(tagId: number) {
	const api = apiNow();
	if (api == null) return;
	void change(() => api.addTagToFlow(tagId));
}

function clearTags() {
	const api = apiNow();
	if (api == null) return;
	void change(() => api.clearFlowTags());
}

function toggle(next: "buckets" | "tags") {
	panel.value = panel.value === next ? null : next;
}

async function openOptions(section?: "account" | "triggers") {
	const url = browser.runtime.getURL(`/options.html${section ? `#${section}` : ""}`);
	// Safari on iOS has no options page API; a tab works everywhere.
	await browser.tabs.create({ url });
	window.close();
}

let ticker: ReturnType<typeof setInterval> | undefined;
const unwatch: Array<() => void> = [];

onMounted(async () => {
	await load();
	ticker = setInterval(() => (now.value = Date.now()), 1000);
	unwatch.push(cacheItem.watch(async () => {
		if (account.value != null) cache.value = await readCache(account.value);
	}));
	unwatch.push(accountItem.watch(() => void load()));
	await refresh();
});

onUnmounted(() => {
	clearInterval(ticker);
	unwatch.forEach((stopWatching) => stopWatching());
});
</script>
