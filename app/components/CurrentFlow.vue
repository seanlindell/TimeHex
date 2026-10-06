<template>
	<ClientOnly>
		<RunningTile v-if="flow != null && flow.Id != null" :flow="flow" :buckets="buckets" :tags="tags" :flow-tags="flowTags" />
		<div v-else class="flex flex-col items-center justify-center gap-3 py-6 text-center">
			<div class="text-3xl font-semibold tabular tracking-tight text-dimmed leading-none">0:00:00</div>
			<p class="text-sm text-muted">Nothing running</p>
			<UButton icon="i-lucide-play" size="lg" @click="show">Start</UButton>
		</div>
	</ClientOnly>
</template>

<script lang="ts" setup>
import { useIntervalFn } from "@vueuse/core";

/**
 * The running timer as a widget on the Insights board: the same raised tile
 * Home shows, or a Start button that opens the timer sheet. The data is the
 * app-wide `useFlowData` request, so it stays in step with Home.
 */
const { flow, buckets, tags, flowTags, refreshFlow } = useFlowData();
const { show, open: sheetOpen } = useTimerSheet();

useIntervalFn(() => {
	if (!sheetOpen.value) refreshFlow();
}, 30000);
</script>
