<template>
	<ClientOnly>
		<div v-if="data != null && data.Id != null" :style="borderStyle" class="p-1.5 rounded-xl border-3 min-w-70">
			<div class="flex justify-between gap-3 items-center">
				<div class="flex gap-3 items-center min-w-0">
					<div class="text-3xl font-bold shrink-0" :style="{ color: data.TimeBucketColor ?? undefined }">{{ data.Code }}</div>

					<div class="flex flex-col min-w-0">
						<div class="md:text-lg text-sm font-bold leading-tight truncate">{{ data.TimeBucketName }}</div>
						<div v-if="data.Description" class="text-xs text-muted truncate max-w-40 md:max-w-64">{{ data.Description }}</div>
						<div class="text-xl font-bold leading-tight tabular-nums">{{ displayTime }}</div>
						<div class="text-[10px] md:text-xs text-muted">{{ startedLabel }}</div>
						<button
							v-if="flowTags.length"
							type="button"
							class="flex flex-wrap items-center gap-1 mt-0.5 cursor-pointer"
							aria-label="Edit tags"
							:disabled="pending"
							@click="adjustOpen = true"
						>
							<span
								v-for="tag in flowTags"
								:key="tag.Id"
								class="flex items-center gap-0.5 text-[10px] md:text-xs font-semibold leading-none px-1.5 py-0.5 rounded-full"
								:style="{ color: tag.Color, backgroundColor: tag.Color + '22' }"
							><Icon name="i-heroicons:tag-solid" class="shrink-0" />{{ tag.Code }}</span>
						</button>
					</div>
				</div>

				<div class="flex gap-1 items-center shrink-0">
					<UButton color="error" icon="i-heroicons:stop-solid" class="cursor-pointer" aria-label="Stop timer" :loading="pending" @click="stopFlow">
						<span class="hidden md:inline">Stop</span>
					</UButton>
					<UButton color="neutral" variant="subtle" icon="i-heroicons:arrows-right-left" class="cursor-pointer" aria-label="Switch bucket" :disabled="pending" @click="startOpen = true">
						<span class="hidden md:inline">Switch</span>
					</UButton>
					<UDropdownMenu :items="moreItems">
						<UButton color="neutral" variant="ghost" icon="i-heroicons:ellipsis-horizontal-circle" square class="cursor-pointer" aria-label="More timer actions" :disabled="pending" />
					</UDropdownMenu>
				</div>
			</div>

			<FlowAdjustModal v-model:open="adjustOpen" :flow="data" :buckets="buckets ?? []" :tags="availableTags ?? []" @saved="refreshAll" />
			<FlowSplitModal v-model:open="splitOpen" :flow="data" :buckets="buckets ?? []" @saved="refreshAll" />
		</div>
		<div v-else class="flex gap-3 items-center">
			<h3 class="text-muted">Nothing running</h3>
			<UButton icon="i-heroicons:play-solid" class="cursor-pointer" @click="startOpen = true">Start</UButton>
		</div>

		<FlowStartModal v-model:open="startOpen" :buckets="buckets ?? []" :tags="availableTags ?? []" :mode="data?.Id != null ? 'switch' : 'start'" @saved="refreshAll" />
	</ClientOnly>
</template>

<script lang="ts" setup>
import type { DropdownMenuItem } from "@nuxt/ui";
import { useTimestamp, useIntervalFn } from "@vueuse/core";
import { DateTime } from "luxon";
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

// The three ways to change a running timer are different operations on the
// server, so they are three separate controls rather than one edit form:
//
// - Switch (`flow/new`) banks the elapsed time as an entry and starts fresh.
// - Adjust (`flow/replace`) rewrites the timer in place; nothing is banked.
// - Split (`flow/split`) banks time up to a chosen moment and carries on.

const { run, watchFetchError } = useApi();

const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all");
watchFetchError(bucketsError, "Couldn't load buckets");
const { data: availableTags, error: tagsError } = useFetch<Tag[]>("/api/tag/all");
watchFetchError(tagsError, "Couldn't load tags");

const { data, refresh, error: flowError } = await useFetch<CurrentFlowView>("/api/flow/current");
watchFetchError(flowError, "Couldn't load current timer");

// "Started at" reads in the account's zone, the same one that groups the
// resulting entry into a day.
const { fromSeconds, now } = useAccountTimezone();

// The readout only shows whole seconds, so tick once a second rather than on
// every animation frame (VueUse's default).
const timeStamp = useTimestamp({ interval: 1000 });

const startOpen = ref(false);
const adjustOpen = ref(false);
const splitOpen = ref(false);
const pending = ref(false);

const anyModalOpen = computed(() => startOpen.value || adjustOpen.value || splitOpen.value);

defineShortcuts({
	meta_s: () => startOpen.value = true,
});

useIntervalFn(() => {
	if (!anyModalOpen.value) refresh();
}, 30000);

const moreItems: DropdownMenuItem[] = [
	{ label: "Adjust timer…", icon: "i-heroicons:pencil-square", onSelect: () => { adjustOpen.value = true; } },
	{ label: "Split timer…", icon: "i-heroicons:scissors", onSelect: () => { splitOpen.value = true; } },
];

const flowTags = computed(() => {
	const ids = data.value?.Tags ?? [];
	const all = availableTags.value ?? [];
	return ids
		.map((id) => all.find((tag) => tag.Id === id))
		.filter((tag): tag is Tag => tag != null);
});

const displayTime = computed(() => {
	if (!data.value || data.value.StartTime == null) return "";

	return formatFlowDuration(timeStamp.value, data.value.StartTime);
});

const startedLabel = computed(() => {
	if (!data.value || data.value.StartTime == null) return "";

	const start = fromSeconds(data.value.StartTime);
	const format = start.hasSame(now(), "day") ? DateTime.TIME_SIMPLE : DateTime.DATETIME_SHORT;
	return `Started ${start.toLocaleString(format)}`;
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

const borderStyle = computed(() => ({
	borderColor: data.value?.TimeBucketColor ?? "#000000",
}));
</script>
