<template>
	<div class="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 p-6">
		<header class="flex flex-col items-center gap-3 text-center">
			<img src="/icon/96.png" alt="" class="size-14" >
			<h1 class="text-2xl font-bold">Paused by TimeHex</h1>
			<p class="muted">
				<strong class="text-neutral-900 dark:text-neutral-100">{{ triggerName }}</strong> stopped
				<strong class="text-neutral-900 dark:text-neutral-100">{{ host || "this page" }}</strong>.
			</p>
		</header>

		<section v-if="flow?.IsRunning" class="card text-sm" aria-label="Running timer">
			Your timer is on <strong>{{ flow.TimeBucketName }}</strong>.
		</section>

		<section v-if="signedIn" class="card">
			<GoalList :what-next="whatNext" />
		</section>

		<div class="flex flex-col gap-2">
			<button type="button" class="btn-primary" @click="goBack">{{ from ? "Go back" : "Close this tab" }}</button>
			<button v-if="continueMinutes > 0 && target" type="button" class="btn-outline" @click="carryOn">
				Continue to {{ host }} for {{ continueMinutes }} minute{{ continueMinutes === 1 ? "" : "s" }}
			</button>
		</div>
	</div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { browser } from "wxt/browser";
import GoalList from "../../components/GoalList.vue";
import { currentAccount, refreshCache, readCache } from "../../lib/account";
import { hostOf } from "../../lib/engine/plan";
import { runtimeItem, type AccountCache } from "../../lib/storage";
import { MAX_CONTINUE_MINUTES } from "../../../shared/triggers/definition";

const query = new URLSearchParams(location.search);
const triggerId = query.get("trigger") ?? "";
const triggerName = (query.get("name") ?? "A trigger").slice(0, 255);
const rawUrl = query.get("url") ?? "";
/** Only ever a web address: this page navigates to it. */
const target = /^https?:\/\//i.test(rawUrl) ? rawUrl : null;
const host = target == null ? "" : hostOf(target);
const rawFrom = query.get("from") ?? "";
/** The page the tab was on before, to go back to without passing the paused page again. */
const from = /^https?:\/\//i.test(rawFrom) ? rawFrom : null;
const continueMinutes = Math.min(MAX_CONTINUE_MINUTES, Math.max(0, Math.floor(Number(query.get("continue")) || 0)));

const cache = ref<AccountCache | null>(null);
const signedIn = ref(false);
const flow = computed(() => cache.value?.flow ?? null);
const whatNext = computed(() => cache.value?.whatNext ?? null);

document.title = `Paused: ${host || "page"}`;

/**
 * Back to where the tab came from. History is no help: its previous entry
 * can be the paused page itself, which would pause again. A tab that came
 * from nowhere (a new tab, a link opened in one) is closed.
 */
async function goBack() {
	if (from != null) {
		location.replace(from);
		return;
	}
	const tab = await browser.tabs.getCurrent();
	if (tab?.id != null) await browser.tabs.remove(tab.id);
	else window.close();
}

async function carryOn() {
	if (target == null) return;
	const runtime = await runtimeItem.getValue();
	const now = Date.now();
	await runtimeItem.setValue({
		...runtime,
		snoozes: [
			...runtime.snoozes.filter((snooze) => snooze.until > now && !(snooze.triggerId === triggerId && snooze.host === host)),
			{ triggerId, host, until: now + continueMinutes * 60_000 },
		],
	});
	location.replace(target);
}

onMounted(async () => {
	const account = await currentAccount();
	signedIn.value = account != null;
	if (account == null) return;
	cache.value = await readCache(account);
	cache.value = (await refreshCache({ flow: true, whatNext: true })) ?? cache.value;
});
</script>
