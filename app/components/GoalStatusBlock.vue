<template>
	<div class="py-2">
		<div class="flex items-center justify-between gap-3">
			<NuxtLink
				:to="`/goal/${goal.goalId}`"
				class="flex min-w-0 items-center gap-2 rounded-md text-sm font-medium text-highlighted hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
			>
				<span class="size-2.5 shrink-0 rounded-full" :style="{ backgroundColor: goal.color }" aria-hidden="true" />
				<span class="truncate">{{ goal.name }}</span>
			</NuxtLink>

			<span class="flex shrink-0 items-center gap-1.5 text-sm tabular-nums text-muted">
				<span class="font-medium text-highlighted">{{ formatHoursMinutes(goal.duration) }}</span>
				<span v-if="targetLabel">{{ targetLabel }}</span>
				<UIcon :name="status.icon" :class="['size-4', status.class]" aria-hidden="true" />
				<span class="sr-only">{{ status.text }}</span>
			</span>
		</div>

		<div class="relative mt-1.5 h-1.5 overflow-hidden rounded-full bg-accented" aria-hidden="true">
			<div class="absolute inset-y-0 left-0 rounded-full" :style="{ width: `${fill}%`, backgroundColor: goal.color }" />
			<div v-if="minMarker != null" class="absolute inset-y-0 w-0.5 bg-highlighted/70" :style="{ left: `${minMarker}%` }" />
		</div>

		<div v-if="goal.overrideId != null" class="mt-1 text-xs text-muted">
			<ULink :to="`/goaloverride/${goal.overrideId}`" class="hover:text-highlighted underline-offset-2 hover:underline">
				Override: {{ goal.overrideReason || "range changed for this day" }}
			</ULink>
		</div>
		<div v-else-if="goal.goalAddedUpdated" class="mt-1 text-xs text-muted">Goal added or updated this day</div>
	</div>
</template>

<script setup lang="ts">
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

// One goal as a progress rail: the fill is time tracked against the goal's
// range, the tick marks the minimum when there is also a maximum, and the
// icon says where the day stands.
const props = defineProps<{
	goal: dataGoalStatusType;
}>();

/** The amount the rail is drawn against: the maximum when there is one, else the minimum. */
const scale = computed(() => props.goal.max ?? props.goal.min ?? null);

const fill = computed(() => {
	if (scale.value == null || scale.value <= 0) return props.goal.duration > 0 ? 100 : 0;
	return Math.min(100, (props.goal.duration / scale.value) * 100);
});

const minMarker = computed(() => {
	if (props.goal.min == null || props.goal.max == null || props.goal.max <= 0) return null;
	if (props.goal.min <= 0 || props.goal.min >= props.goal.max) return null;
	return (props.goal.min / props.goal.max) * 100;
});

const targetLabel = computed(() => {
	const { min, max } = props.goal;
	if (min != null && max != null) return `of ${formatHoursMinutes(min)}–${formatHoursMinutes(max)}`;
	if (min != null) return `of ${formatHoursMinutes(min)}`;
	if (max != null) return `· up to ${formatHoursMinutes(max)}`;
	return "";
});

const status = computed(() => {
	switch (props.goal.status) {
		case "complete":
			return { icon: "i-lucide-check", class: "text-primary", text: "complete" };
		case "over":
			return { icon: "i-lucide-x", class: "text-error", text: "over the maximum" };
		case "fail":
			return { icon: "i-lucide-x", class: "text-error", text: "missed" };
		default:
			return { icon: "i-lucide-minus", class: "text-dimmed", text: "in progress" };
	}
});
</script>
