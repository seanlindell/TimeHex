<template>
	<section class="flex flex-col gap-3" aria-label="Today">
		<div class="flex items-baseline justify-between gap-2">
			<h2 class="text-sm font-semibold text-highlighted">Today</h2>
			<NuxtLink :to="dayLink" class="text-xs text-muted hover:text-highlighted focus-ring rounded-sm readout">{{ dateLabel }}</NuxtLink>
		</div>

		<div class="flex items-center gap-4">
			<CockpitRadialGauge :value="dayPercentage" :size="104" :stroke="8" label="of goals" />
			<dl class="flex flex-col gap-1.5 min-w-0">
				<div>
					<dt class="text-xs text-muted">Tracked</dt>
					<dd class="readout text-xl font-semibold text-highlighted leading-tight">{{ formatDuration(trackedSeconds) }}</dd>
				</div>
				<div>
					<dt class="text-xs text-muted">Goals met</dt>
					<dd class="readout text-base leading-tight" :class="goals.length > 0 && goalsMet === goals.length ? 'text-success' : 'text-default'">{{ goalsMet }}<span class="text-muted">/{{ goals.length }}</span></dd>
				</div>
			</dl>
		</div>

		<div v-if="goals.length > 0" class="flex flex-col gap-2.5">
			<CockpitGoalGauge v-for="goal in goals" :key="goal.goalId" :goal="goal" dense />
		</div>
		<p v-else-if="status !== 'pending'" class="text-xs text-muted">
			No goals yet. <NuxtLink to="/goal" class="text-primary hover:underline focus-ring rounded-sm">Create one</NuxtLink> to see it here.
		</p>
	</section>
</template>

<script setup lang="ts">
import { useIntervalFn } from "@vueuse/core";

/**
 * The "Today" gauges every page keeps in view: the day percentage as a dial,
 * then one thin gauge per goal. The data is today's composite in the account's
 * zone, refreshed after timer actions and once a minute while the page is open.
 */
const { composite, trackedSeconds, dayPercentage, refresh, status } = useTodayComposite();
const { now, todayDateString } = useAccountTimezone();

const goals = computed(() => composite.value?.goalStatuses ?? []);
const goalsMet = computed(() => goals.value.filter((goal) => goal.status === "complete").length);

const dayLink = computed(() => `/day/${todayDateString.value}`);
const dateLabel = computed(() => now().toFormat("ccc d LLL"));

useIntervalFn(() => { refresh(); }, 60000);
</script>
