<template>
	<ClientOnly>
		<div class="relative overflow-hidden panel-raised">
			<!-- The 2px status bar along the top edge: the bucket colour while running, the line colour when idle. -->
			<div class="absolute inset-x-0 top-0 h-0.5" :style="{ backgroundColor: isRunning ? (flow?.TimeBucketColor ?? 'var(--cp-amber)') : 'var(--ui-border-accented)' }" aria-hidden="true" />

			<div v-if="flow != null && flow.Id != null" class="flex flex-col gap-2 p-3 pt-3.5">
				<div class="flex items-center justify-between gap-2 text-xs text-muted">
					<span class="flex items-center gap-1.5">
						<span class="size-1.5 rounded-full bg-primary animate-pulse motion-reduce:animate-none" aria-hidden="true" />
						Running
					</span>
					<span class="readout">since {{ startLabel }}</span>
				</div>

				<div class="readout text-[2.4rem] leading-none font-semibold text-highlighted" aria-live="off">{{ displayTime }}</div>

				<div class="flex items-baseline gap-2 min-w-0">
					<span class="readout text-lg font-bold shrink-0 leading-tight" :style="{ color: flow.TimeBucketColor ?? undefined }">{{ flow.Code }}</span>
					<span class="truncate text-sm text-default leading-tight">{{ title }}</span>
				</div>

				<button
					v-if="flowTags.length"
					type="button"
					class="flex flex-wrap items-center gap-1 cursor-pointer focus-ring rounded-sm self-start"
					aria-label="Edit tags"
					:disabled="pending"
					@click="adjustOpen = true"
				>
					<span
						v-for="tag in flowTags"
						:key="tag.Id"
						class="readout inline-flex items-center gap-0.5 text-[11px] font-medium leading-none px-1.5 py-0.5 rounded-sm border"
						:style="{ color: tag.Color, borderColor: tag.Color + '66' }"
					><Icon name="i-lucide-tag" class="shrink-0" aria-hidden="true" />{{ tag.Code }}</span>
				</button>

				<div class="flex items-center gap-1.5 pt-1">
					<UButton color="error" size="sm" icon="i-lucide-square" aria-label="Stop timer" :loading="pending" @click="stopFlow">Stop</UButton>
					<UButton color="neutral" variant="outline" size="sm" icon="i-lucide-arrow-left-right" aria-label="Switch bucket" :disabled="pending" @click="startOpen = true">Switch</UButton>
					<UDropdownMenu :items="moreItems" :content="{ align: 'end' }">
						<UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-ellipsis" square aria-label="More timer actions" :disabled="pending" />
					</UDropdownMenu>
				</div>

				<FlowAdjustModal v-model:open="adjustOpen" :flow="flow" :buckets="buckets ?? []" :tags="availableTags ?? []" @saved="refreshAll" />
				<FlowSplitModal v-model:open="splitOpen" :flow="flow" :buckets="buckets ?? []" @saved="refreshAll" />
			</div>

			<div v-else class="flex flex-col gap-2 p-3 pt-3.5">
				<div class="flex items-center justify-between text-xs text-muted">
					<span>Timer</span>
					<span class="readout">idle</span>
				</div>
				<div class="readout text-[2.4rem] leading-none font-semibold text-dimmed">0:00:00</div>
				<div class="text-sm text-muted">No timer running</div>
				<div class="pt-1">
					<UButton size="sm" icon="i-lucide-play" @click="startOpen = true">
						Start
						<template v-if="shortcut" #trailing>
							<span class="inline-flex gap-0.5"><UKbd value="meta" size="sm" variant="subtle" /><UKbd value="s" size="sm" variant="subtle" /></span>
						</template>
					</UButton>
				</div>
			</div>
		</div>

		<FlowStartModal v-model:open="startOpen" :buckets="buckets ?? []" :tags="availableTags ?? []" :mode="flow?.Id != null ? 'switch' : 'start'" @saved="refreshAll" />

		<template #fallback>
			<div class="panel-raised h-36" aria-hidden="true" />
		</template>
	</ClientOnly>
</template>

<script lang="ts" setup>
import type { DropdownMenuItem } from "@nuxt/ui";
import { useTimestamp, useIntervalFn } from "@vueuse/core";
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

// The timer as an instrument. The three ways to change a running timer are
// different operations on the server, so they are three separate controls:
//
// - Switch (`flow/new`) banks the elapsed time as an entry and starts fresh.
// - Adjust (`flow/replace`) rewrites the timer in place; nothing is banked.
// - Split (`flow/split`) banks time up to a chosen moment and carries on.

const props = withDefaults(defineProps<{
	/**
	 * Whether this instance owns the ⌘S shortcut. The status panel does; a
	 * second copy (the dashboard widget, the mobile status sheet) must not,
	 * or one keypress would open two dialogs.
	 */
	shortcut?: boolean;
}>(), { shortcut: true });

const { run, watchFetchError } = useApi();

const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all");
watchFetchError(bucketsError, "Couldn't load buckets");
const { data: availableTags, error: tagsError } = useFetch<Tag[]>("/api/tag/all");
watchFetchError(tagsError, "Couldn't load tags");

const { flow, isRunning, refresh } = useCurrentFlow();

// Entry times are the account's wall clock — see useAccountTimezone.
const { fromSeconds } = useAccountTimezone();

// The readout only shows whole seconds, so tick once a second rather than on
// every animation frame (VueUse's default).
const timeStamp = useTimestamp({ interval: 1000 });

const startOpen = ref(false);
const adjustOpen = ref(false);
const splitOpen = ref(false);
const pending = ref(false);

const anyModalOpen = computed(() => startOpen.value || adjustOpen.value || splitOpen.value);

if (props.shortcut) {
	defineShortcuts({
		meta_s: () => { startOpen.value = true; },
	});
}

useIntervalFn(() => {
	if (!anyModalOpen.value) refresh();
}, 30000);

const moreItems: DropdownMenuItem[] = [
	{ label: "Adjust timer…", icon: "i-lucide-square-pen", onSelect: () => { adjustOpen.value = true; } },
	{ label: "Split timer…", icon: "i-lucide-scissors", onSelect: () => { splitOpen.value = true; } },
];

const flowTags = computed(() => {
	const ids = flow.value?.Tags ?? [];
	const all = availableTags.value ?? [];
	return ids
		.map((id) => all.find((tag) => tag.Id === id))
		.filter((tag): tag is Tag => tag != null);
});

const displayTime = computed(() => {
	if (!flow.value || flow.value.StartTime == null) return "";

	return formatFlowDuration(timeStamp.value, flow.value.StartTime);
});

const startLabel = computed(() => {
	if (!flow.value || flow.value.StartTime == null) return "";

	return fromSeconds(flow.value.StartTime).toFormat("HH:mm");
});

/** What the timer is for: its description, or the bucket's name when it has none. */
const title = computed(() => {
	if (flow.value == null) return "";

	return flow.value.Description || flow.value.TimeBucketName || "";
});

/** Every page's data can depend on the timer (today's entries, goal progress), so refresh it all. */
async function refreshAll() {
	await refreshNuxtData();
}

async function stopFlow() {
	if (pending.value) return;

	const result = await run(() => $fetch<IActionResult<null>>("/api/flow/stop", {
		method: "POST",
	}), { pending, errorTitle: "Couldn't stop timer" });

	if (result == null) return;

	await refreshAll();
}
</script>
