<template>
	<section aria-labelledby="goals-heading">
		<div class="mb-2 flex items-baseline justify-between">
			<h2 id="goals-heading" class="text-sm font-semibold">Today's goals</h2>
			<span v-if="whatNext" class="text-sm font-semibold">{{ formatPercent(whatNext.CurrentPercentage) }} complete</span>
		</div>
		<p v-if="whatNext == null" class="muted text-sm">Loading…</p>
		<p v-else-if="whatNext.Goals.length === 0" class="muted text-sm">No goals count today.</p>
		<ul v-else class="flex flex-col gap-2">
			<li v-for="goal in whatNext.Goals" :key="goal.GoalId" class="flex flex-col gap-1">
				<div class="flex items-center gap-2 text-sm">
					<ColorDot :color="goal.Color" />
					<span class="min-w-0 flex-1 truncate">{{ goal.Name }}</span>
					<span class="muted tabular-nums">{{ formatDuration(goal.Duration) }}<template v-if="target(goal) != null"> / {{ formatDuration(target(goal)!) }}</template></span>
					<component :is="statusIcon(goal.Status)" :class="statusClass(goal.Status)" class="size-4 shrink-0" :aria-label="statusLabel(goal.Status)" role="img" />
				</div>
				<div
					class="h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700"
					role="progressbar"
					:aria-label="`${goal.Name} progress`"
					aria-valuemin="0"
					aria-valuemax="100"
					:aria-valuenow="Math.round(progress(goal))"
				>
					<div class="h-full rounded-full bg-emerald-600" :class="{ 'bg-amber-600': goal.Status === 'over' }" :style="{ width: `${progress(goal)}%` }" />
				</div>
			</li>
		</ul>
	</section>
</template>

<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleDashed } from "@lucide/vue";
import ColorDot from "./ColorDot.vue";
import { formatDuration, formatPercent } from "../lib/format";
import type { WhatNextView } from "../lib/api";

defineProps<{ whatNext: WhatNextView | null }>();

type Goal = WhatNextView["Goals"][number];

function target(goal: Goal): number | null {
	return goal.Minimum ?? goal.Maximum;
}

function progress(goal: Goal): number {
	const goalTarget = target(goal);
	if (goalTarget == null || goalTarget <= 0) return goal.Status === "complete" ? 100 : 0;
	return Math.min(100, (goal.Duration / goalTarget) * 100);
}

function statusIcon(status: Goal["Status"]) {
	return status === "complete" ? CircleCheck : status === "over" ? CircleAlert : CircleDashed;
}

function statusClass(status: Goal["Status"]): string {
	return status === "complete" ? "text-emerald-700 dark:text-emerald-400" : status === "over" ? "text-amber-700 dark:text-amber-400" : "muted";
}

function statusLabel(status: Goal["Status"]): string {
	return status === "complete" ? "Complete" : status === "over" ? "Over its maximum" : "Not complete yet";
}
</script>
