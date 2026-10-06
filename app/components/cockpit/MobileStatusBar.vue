<template>
	<div class="md:hidden sticky top-0 z-20 bg-muted border-b border-default">
		<div class="relative flex items-center gap-3 px-3 h-12">
			<div class="absolute inset-x-0 top-0 h-0.5" :style="{ backgroundColor: isRunning ? (flow?.TimeBucketColor ?? 'var(--cp-amber)') : 'var(--ui-border-accented)' }" aria-hidden="true" />

			<NuxtLink to="/dashboard" class="text-sm font-bold text-primary leading-none focus-ring rounded-sm shrink-0">TimeHex</NuxtLink>

			<ClientOnly>
				<div class="flex items-baseline gap-2 min-w-0 flex-1">
					<template v-if="isRunning && flow">
						<span class="readout text-base font-semibold text-highlighted leading-none">{{ displayTime }}</span>
						<span class="readout text-sm font-bold leading-none truncate" :style="{ color: flow.TimeBucketColor ?? undefined }">{{ flow.Code }}</span>
					</template>
					<span v-else class="text-sm text-muted leading-none">No timer</span>
				</div>
				<template #fallback>
					<div class="flex-1" />
				</template>
			</ClientOnly>

			<span class="readout text-sm text-default leading-none shrink-0" aria-label="Day completion">{{ dayPercentage }}<span class="text-muted">%</span></span>

			<UButton size="xs" color="neutral" variant="subtle" icon="i-lucide-gauge" aria-label="Open status" @click="sheetOpen = true">Status</UButton>
		</div>

		<UDrawer v-model:open="sheetOpen" title="Status" description="The running timer and today's gauges." :ui="{ content: 'bg-muted' }">
			<template #body>
				<div class="flex flex-col gap-4 pb-4">
					<CurrentFlow :shortcut="false" />
					<CockpitDayGauges />
				</div>
			</template>
		</UDrawer>
	</div>
</template>

<script setup lang="ts">
import { useTimestamp } from "@vueuse/core";

/**
 * Below `md` the status panel collapses into this bar: the clock, the bucket
 * code and the day percentage stay in view, and the gauges are a sheet away.
 */
const { flow, isRunning } = useCurrentFlow();
const { dayPercentage } = useTodayComposite();

const sheetOpen = ref(false);

// Whole seconds only, so tick once a second.
const timeStamp = useTimestamp({ interval: 1000 });

const displayTime = computed(() => {
	if (!flow.value || flow.value.StartTime == null) return "";

	return formatFlowDuration(timeStamp.value, flow.value.StartTime);
});

const router = useRouter();
router.afterEach(() => { sheetOpen.value = false; });
</script>
