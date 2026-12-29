<template>
	<li class="relative">
		<NuxtLink
			:to="`/goal/${goal.goalId}`"
			class="grid grid-cols-[3.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 p-2.5 -mx-2.5 rounded-xl hover:bg-elevated transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		>
			<span class="sr-only">Edit goal </span>
			<BucketCode :code="goal.code" :color="goal.color" size="sm" class="row-span-2 self-center w-full" />{{ " " }}
			<span class="font-semibold text-highlighted wrap-anywhere leading-tight">{{ goal.name }}</span>{{ " " }}
			<span class="flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap" :class="state.class">
				{{ state.label }}<Icon :name="state.icon" aria-hidden="true" />
			</span>{{ " " }}
			<!-- The times take a line of their own when a goal between two bounds leaves the bar no room. -->
			<span class="col-start-2 col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
				<span class="relative h-2 flex-1 min-w-20 rounded-full bg-accented" aria-hidden="true">
					<span class="swatch absolute inset-y-0 left-0 rounded-full" :style="{ width: `${bar.fill}%`, backgroundColor: goal.color }" />
					<!-- The target: a goal with a maximum too gets a second mark where the room ends. -->
					<span v-for="mark in bar.marks" :key="mark" class="absolute -inset-y-1 w-0.5 rounded-full bg-(--ui-text-highlighted)" :style="{ left: `calc(${mark}% - 1px)` }" />
				</span>
				<!-- One width for the usual lengths, so the bars above each other are equally long. -->
				<span class="min-w-[8rem] ml-auto text-right text-sm text-muted tabular-nums"><span class="font-semibold text-default">{{ formatHoursMinutes(goal.duration) }}</span>{{ target }}</span>
			</span>
		</NuxtLink>
		<UTooltip v-if="goal.overrideId != null" :text="goal.overrideReason ?? 'Goal override'">
			<ULink :to="`/goaloverride/${goal.overrideId}`" class="inline-flex items-center gap-1 min-h-6 text-xs font-semibold text-muted hover:text-highlighted rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
				<Icon name="i-lucide-sliders-horizontal" aria-hidden="true" />Goal override active
			</ULink>
		</UTooltip>
		<p v-else-if="goal.goalAddedUpdated" class="text-xs font-semibold text-muted">Goal added or updated on this day</p>
	</li>
</template>

<script setup lang="ts">
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

const props = defineProps<{ goal: dataGoalStatusType }>();

const target = computed(() => {
	const { min, max } = props.goal;
	if (min != null && min === max) return ` of exactly ${formatHoursMinutes(min)}`;
	if (min != null && max != null) return ` of ${formatHoursMinutes(min)} to ${formatHoursMinutes(max)}`;
	if (min != null) return ` of ${formatHoursMinutes(min)}`;
	if (max != null) return ` of ${formatHoursMinutes(max)} max`;
	// A goal can leave a day without a target (weekends, say); that day counts as met.
	return ", no target";
});

const bar = computed(() => goalBar(props.goal.duration, props.goal.min, props.goal.max));

const state = computed(() => {
	const { status, min, max, duration } = props.goal;
	if (status === "complete") return { label: "Met", icon: "i-lucide-check", class: "text-primary" };
	if (max != null && duration > max) return { label: `${formatHoursMinutes(duration - max)} over`, icon: "i-lucide-x", class: "text-error" };
	const short = min != null ? `${formatHoursMinutes(min - duration)} ${status === "fail" ? "short" : "to go"}` : "Open";
	return status === "fail" ? { label: short, icon: "i-lucide-x", class: "text-error" } : { label: short, icon: "i-lucide-minus", class: "text-muted" };
});
</script>
