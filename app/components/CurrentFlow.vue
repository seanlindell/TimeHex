<template>
	<ClientOnly>
		<div v-if="flow != null && flow.Id != null" class="flex items-center gap-4">
			<span class="size-3 shrink-0 rounded-[3px]" :style="{ backgroundColor: flow.TimeBucketColor ?? 'var(--ui-text-dimmed)' }" aria-hidden="true" />
			<div class="min-w-0 flex-1">
				<div class="flex items-baseline gap-2">
					<span class="display text-lg font-semibold" :style="{ color: flow.TimeBucketColor ?? undefined }">{{ flow.Code }}</span>
					<span class="truncate text-sm font-medium text-highlighted">{{ title }}</span>
				</div>
				<div class="flex flex-wrap items-center gap-x-2 text-xs text-muted">
					<span>since {{ startedAt }}</span>
					<span v-for="tag in flowTags" :key="tag.Id" class="inline-flex items-center gap-0.5 font-semibold" :style="{ color: tag.Color }">
						<UIcon name="i-lucide-tag" class="size-3" aria-hidden="true" />{{ tag.Code }}
					</span>
				</div>
			</div>
			<output class="display text-2xl font-semibold text-highlighted" aria-label="Elapsed time">{{ displayTime }}</output>
			<UButton color="neutral" variant="outline" icon="i-lucide-square" class="cursor-pointer" aria-label="Stop timer" :loading="pending" @click="stopFlow">
				<span class="hidden sm:inline">Stop</span>
			</UButton>
		</div>
		<p v-else class="text-sm text-muted">Nothing running. Start a timer from the dock below.</p>
	</ClientOnly>
</template>

<script lang="ts" setup>
import { DateTime } from "luxon";

// The Insights widget's view of the running timer. The controls that change a
// timer live in the dock, which is always on screen; this is the read-out.
const { flowRequest, flow, flowTags, displayTime, title, pending, stopFlow } = useCurrentFlow();
await flowRequest;

const { fromSeconds } = useAccountTimezone();

const startedAt = computed(() => {
	if (flow.value?.StartTime == null) return "";
	return fromSeconds(flow.value.StartTime).setLocale("en-US").toLocaleString(DateTime.TIME_SIMPLE);
});
</script>
