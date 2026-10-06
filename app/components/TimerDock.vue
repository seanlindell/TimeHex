<template>
	<div class="fixed inset-x-0 bottom-(--tabbar-height) md:bottom-0 z-30 border-t border-default bg-default shadow-[0_-10px_30px_-18px_rgba(21,24,29,0.35)] dark:shadow-[0_-10px_30px_-18px_rgba(0,0,0,0.8)]">
		<ClientOnly>
			<div class="mx-auto flex h-(--dock-height) max-w-7xl items-center gap-3 md:gap-5 px-4 md:px-6">
				<template v-if="flow != null && flow.Id != null">
					<span class="size-3 shrink-0 rounded-[3px]" :style="{ backgroundColor: flow.TimeBucketColor ?? 'var(--ui-text-dimmed)' }" aria-hidden="true" />
					<span class="hidden md:inline display shrink-0 text-lg font-semibold" :style="{ color: flow.TimeBucketColor ?? undefined }" :aria-label="`Bucket ${flow.TimeBucketName ?? flow.Code ?? ''}`">{{ flow.Code }}</span>

					<!--
						On a phone the strip is two short lines: what is running, then
						the clock. From md up it is one row, with the clock on its own.
					-->
					<div class="min-w-0 flex-1">
						<div class="flex min-w-0 items-baseline gap-1.5 text-sm font-medium text-highlighted">
							<span class="md:hidden display shrink-0 font-semibold" :style="{ color: flow.TimeBucketColor ?? undefined }">{{ flow.Code }}</span>
							<span class="truncate">{{ title }}</span>
						</div>
						<div class="flex items-center gap-2 text-xs text-muted">
							<span class="md:hidden display shrink-0 text-lg font-semibold leading-6 text-highlighted">{{ displayTime }}</span>
							<span class="shrink-0">since {{ startedAt }}</span>
							<button
								v-if="flowTags.length"
								type="button"
								class="hidden sm:flex min-w-0 items-center gap-1 rounded-md cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
								aria-label="Edit tags"
								:disabled="pending"
								@click="adjustOpen = true"
							>
								<span
									v-for="tag in flowTags"
									:key="tag.Id"
									class="inline-flex items-center gap-0.5 rounded-sm px-1 text-[11px] font-semibold leading-4"
									:style="{ color: tag.Color, backgroundColor: `color-mix(in oklab, ${tag.Color} 12%, transparent)` }"
								><UIcon name="i-lucide-tag" class="size-3 shrink-0" aria-hidden="true" />{{ tag.Code }}</span>
							</button>
						</div>
					</div>

					<output class="hidden md:block display shrink-0 text-2xl font-semibold text-highlighted" aria-label="Elapsed time">{{ displayTime }}</output>

					<div class="flex shrink-0 items-center gap-1.5">
						<UButton color="neutral" variant="outline" icon="i-lucide-square" class="cursor-pointer" aria-label="Stop timer" :loading="pending" @click="stopFlow">
							<span class="hidden md:inline">Stop</span>
						</UButton>
						<UButton color="neutral" variant="outline" icon="i-lucide-arrow-left-right" class="cursor-pointer" aria-label="Switch bucket" :disabled="pending" @click="startOpen = true">
							<span class="hidden md:inline">Switch</span>
						</UButton>
						<UDropdownMenu :items="moreItems" :content="{ side: 'top', align: 'end', sideOffset: 8 }">
							<UButton color="neutral" variant="ghost" icon="i-lucide-ellipsis" square class="cursor-pointer" aria-label="More timer actions" :disabled="pending" />
						</UDropdownMenu>
					</div>

					<FlowAdjustModal v-model:open="adjustOpen" :flow="flow" :buckets="buckets ?? []" :tags="tags ?? []" @saved="refreshAll" />
					<FlowSplitModal v-model:open="splitOpen" :flow="flow" :buckets="buckets ?? []" @saved="refreshAll" />
				</template>

				<template v-else>
					<span class="size-3 shrink-0 rounded-[3px] border border-dashed border-accented" aria-hidden="true" />
					<div class="min-w-0 flex-1">
						<div class="text-sm font-medium text-highlighted">Nothing running</div>
						<div class="hidden sm:block text-xs text-muted">Start a timer and it draws itself on today's timeline.</div>
					</div>
					<UButton icon="i-lucide-play" class="cursor-pointer" @click="startOpen = true">Start a timer</UButton>
				</template>

				<FlowStartModal v-model:open="startOpen" :buckets="buckets ?? []" :tags="tags ?? []" :mode="flow?.Id != null ? 'switch' : 'start'" @saved="refreshAll" />
			</div>

			<template #fallback>
				<div class="h-(--dock-height)" />
			</template>
		</ClientOnly>
	</div>
</template>

<script lang="ts" setup>
import type { DropdownMenuItem } from "@nuxt/ui";
import { useIntervalFn } from "@vueuse/core";
import { DateTime } from "luxon";

// The three ways to change a running timer are different operations on the
// server, so they are three separate controls rather than one edit form:
//
// - Switch (`flow/new`) banks the elapsed time as an entry and starts fresh.
// - Adjust (`flow/replace`) rewrites the timer in place; nothing is banked.
// - Split (`flow/split`) banks time up to a chosen moment and carries on.

const { flowRequest, flow, refresh, buckets, tags, flowTags, displayTime, title, pending, stopFlow, refreshAll } = useCurrentFlow();
await flowRequest;

const { fromSeconds } = useAccountTimezone();

const startOpen = ref(false);
const adjustOpen = ref(false);
const splitOpen = ref(false);

const anyModalOpen = computed(() => startOpen.value || adjustOpen.value || splitOpen.value);

defineShortcuts({
	meta_s: () => startOpen.value = true,
});

useIntervalFn(() => {
	if (!anyModalOpen.value) refresh();
}, 30000);

const moreItems: DropdownMenuItem[] = [
	{ label: "Adjust timer…", icon: "i-lucide-square-pen", onSelect: () => { adjustOpen.value = true; } },
	{ label: "Split timer…", icon: "i-lucide-scissors", onSelect: () => { splitOpen.value = true; } },
];

const startedAt = computed(() => {
	if (flow.value?.StartTime == null) return "";
	return fromSeconds(flow.value.StartTime).setLocale("en-US").toLocaleString(DateTime.TIME_SIMPLE);
});
</script>
