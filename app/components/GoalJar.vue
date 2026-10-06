<template>
	<NuxtLink
		:to="`/goal/${goal.goalId}`"
		class="group flex flex-col items-center gap-2.5 rounded-tile p-2 w-28 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		:aria-label="ariaLabel"
	>
		<div class="relative w-16 h-36 rounded-full overflow-hidden" :style="{ backgroundColor: tint }" aria-hidden="true">
			<div
				class="absolute inset-x-0 bottom-0 rounded-full transition-[height] duration-500 ease-out motion-reduce:transition-none"
				:style="{ height: `${fill}%`, backgroundColor: goal.color, minHeight: fill > 0 ? '16px' : '0' }"
			/>
			<!-- A limit-only goal fills toward its cap, drawn as the dashed line it must stay under. -->
			<div v-if="goal.max != null && goal.min == null" class="absolute inset-x-3.5 top-3 border-t-2 border-dashed" :style="{ borderColor: goal.color }" />
		</div>
		<div class="text-center min-w-0 w-full">
			<div class="text-xs font-medium text-default leading-tight line-clamp-2">{{ goal.name }}</div>
			<div class="mt-0.5 flex items-center justify-center gap-1 text-sm font-semibold tabular text-highlighted">
				<UIcon v-if="status === 'complete'" name="i-lucide-check" class="size-3.5 text-primary" aria-hidden="true" />
				<UIcon v-else-if="status === 'over'" name="i-lucide-triangle-alert" class="size-3.5 text-error" aria-hidden="true" />
				{{ goal.formattedDuration }}
			</div>
			<div class="text-[11px] text-muted tabular whitespace-nowrap">{{ targetLabel }}</div>
			<div v-if="goal.overrideId != null" class="text-[11px] text-primary font-medium">override</div>
		</div>
	</NuxtLink>
</template>

<script setup lang="ts">
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

/**
 * A goal as a jar: a tall pill that fills from the bottom in the goal's colour
 * as the day's tracked time approaches its minimum (or, for a limit-only goal,
 * its maximum, with the dashed line marking the cap).
 */
const props = defineProps<{ goal: dataGoalStatusType }>();

const target = computed(() => props.goal.min ?? props.goal.max ?? null);

const fill = computed(() => {
	if (target.value == null || target.value <= 0) return props.goal.duration > 0 ? 100 : 0;
	return Math.max(0, Math.min(100, (props.goal.duration / target.value) * 100));
});

const status = computed(() => {
	if (props.goal.status === "over" || props.goal.status === "fail") return "over";
	if (props.goal.complete || props.goal.status === "complete") return "complete";
	return "incomplete";
});

const tint = computed(() => `color-mix(in oklab, ${props.goal.color} 16%, var(--tiles-surface))`);

function short(seconds: number) {
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	if (hours === 0) return `${minutes}m`;
	return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

const targetLabel = computed(() => {
	const { min, max } = props.goal;
	if (min != null && max != null) return `${short(min)} – ${short(max)}`;
	if (min != null) return `min ${short(min)}`;
	if (max != null) return `max ${short(max)}`;
	return "any amount";
});

const ariaLabel = computed(() => `${props.goal.name}: ${props.goal.formattedDuration} tracked, ${targetLabel.value}, ${status.value}`);
</script>
