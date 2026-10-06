<template>
	<div class="flex flex-col gap-1 min-w-0">
		<div class="flex items-baseline justify-between gap-2 min-w-0">
			<div class="flex items-baseline gap-1.5 min-w-0">
				<span class="size-1.5 rounded-full shrink-0 self-center" :style="{ backgroundColor: goal.color }" aria-hidden="true" />
				<!-- The name opens the goal, as the old goal block did. The landing page's mock gauges have no goal behind them. -->
				<NuxtLink
					v-if="goal.goalId > 0"
					:to="`/goal/${goal.goalId}`"
					class="text-sm truncate hover:underline focus-ring rounded-sm"
					:class="dense ? 'text-default' : 'text-highlighted font-medium'"
				>{{ goal.name }}</NuxtLink>
				<span v-else class="text-sm truncate" :class="dense ? 'text-default' : 'text-highlighted font-medium'">{{ goal.name }}</span>
				<UTooltip v-if="goal.overrideId != null" :text="goal.overrideReason ?? 'Goal override'">
					<ULink :to="`/goaloverride/${goal.overrideId}`" class="text-xs text-muted hover:text-highlighted focus-ring rounded-sm shrink-0" aria-label="Goal override active">override</ULink>
				</UTooltip>
				<UTooltip v-else-if="goal.goalAddedUpdated" text="Goal added or updated this day">
					<span class="text-xs text-muted shrink-0">changed</span>
				</UTooltip>
			</div>
			<span class="readout text-sm shrink-0" :class="statusTextClass">{{ formatDuration(goal.duration) }}</span>
		</div>

		<div class="relative h-1.5 rounded-sm bg-accented overflow-visible" role="img" :aria-label="ariaLabel">
			<div
				class="absolute inset-y-0 left-0 rounded-sm transition-[width] duration-500 ease-out motion-reduce:transition-none"
				:style="{ width: `${fillPercent}%`, backgroundColor: fillColor }"
			/>
			<!-- Min and max markers: thin ticks that stand above the track. -->
			<span
				v-if="minPercent != null"
				class="absolute -top-[3px] -bottom-[3px] w-0.5 -translate-x-1/2 rounded-[1px] bg-inverted"
				:style="{ left: `${minPercent}%` }"
				aria-hidden="true"
			/>
			<span
				v-if="maxPercent != null"
				class="absolute -top-[3px] -bottom-[3px] w-0.5 -translate-x-1/2 rounded-[1px] bg-inverted"
				:style="{ left: `${maxPercent}%` }"
				aria-hidden="true"
			/>
		</div>

		<div v-if="!dense" class="flex justify-between text-xs text-muted readout">
			<span>{{ goal.min != null ? `min ${formatDuration(goal.min)}` : "no minimum" }}</span>
			<span>{{ goal.max != null ? `max ${formatDuration(goal.max)}` : "no maximum" }}</span>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

/**
 * A thin horizontal gauge for one goal: the fill is the time logged, the ticks
 * are the goal's minimum and maximum, and the colour is the status — ok-green
 * when the goal is met, alarm-red when it is over or failed, muted while it is
 * still in progress. Shared by the status panel (dense) and the day page.
 */
const props = withDefaults(defineProps<{
	goal: dataGoalStatusType;
	/** The panel's compact form: no min/max caption. */
	dense?: boolean;
}>(), { dense: false });

/**
 * The scale the track represents. With a maximum the track runs a little past
 * it so "over" is visible; with only a minimum it runs past that so a met goal
 * reads as past the tick; with neither it is simply the time logged.
 */
const scale = computed(() => {
	const { min, max, duration } = props.goal;
	if (max != null && max > 0) return Math.max(max * 1.15, duration);
	if (min != null && min > 0) return Math.max(min * 1.3, duration * 1.05);
	return Math.max(duration, 3600);
});

const toPercent = (seconds: number) => Math.max(0, Math.min(100, (seconds / scale.value) * 100));

const fillPercent = computed(() => toPercent(props.goal.duration));
const minPercent = computed(() => (props.goal.min != null && props.goal.min > 0 ? toPercent(props.goal.min) : null));
const maxPercent = computed(() => (props.goal.max != null && props.goal.max > 0 ? toPercent(props.goal.max) : null));

const tone = computed<"ok" | "alarm" | "muted">(() => {
	const status = props.goal.status;
	if (status === "complete") return "ok";
	if (status === "over" || status === "fail") return "alarm";
	return "muted";
});

const fillColor = computed(() => {
	if (tone.value === "ok") return "var(--cp-ok)";
	if (tone.value === "alarm") return "var(--cp-alarm)";
	return "var(--ui-text-dimmed)";
});

const statusTextClass = computed(() => {
	if (tone.value === "ok") return "text-success";
	if (tone.value === "alarm") return "text-error";
	return "text-muted";
});

const ariaLabel = computed(() => {
	const parts = [`${props.goal.name}: ${formatDuration(props.goal.duration)} logged`];
	if (props.goal.min != null) parts.push(`minimum ${formatDuration(props.goal.min)}`);
	if (props.goal.max != null) parts.push(`maximum ${formatDuration(props.goal.max)}`);
	parts.push(tone.value === "ok" ? "on target" : tone.value === "alarm" ? "over" : "in progress");
	return parts.join(", ");
});
</script>
