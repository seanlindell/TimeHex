<template>
	<div class="surface divide-y divide-default overflow-hidden">
		<CatalogRow
			v-for="goal in goals"
			:key="goal.Id"
			:to="`/goal/${goal.Id}`"
			:code="goal.Code"
			:name="goal.Name"
			:color="goal.Color"
			:label="`Edit goal ${goal.Name}${goal.Favorite ? ' (favorite)' : ''}`"
		>
			<template #details>{{ detailLabel(goal) }}</template>
			<template #trailing>
				<!-- Lucide has no solid star: the favourite is the same outline, filled. That needs the inline SVG, as the default CSS mask has no path to fill. -->
				<Icon
					v-if="goal.Favorite"
					name="i-lucide-star"
					mode="svg"
					class="size-4 [&_path]:fill-current"
					:style="{ color: goal.Color }"
					aria-hidden="true"
				/>
			</template>
		</CatalogRow>
		<p v-if="goals != null && goals.length === 0" class="px-4 py-6 text-sm text-muted">No goals yet. A goal gives a bucket a daily range and the day a percentage.</p>
	</div>
</template>

<script setup lang="ts">
import type { Goal } from "~~/shared/types/service/Goal";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

const { watchFetchError } = useApi();
const { data: goals, error: goalsError } = useFetch<Goal[]>("/api/goal/all");
watchFetchError(goalsError, "Couldn't load goals");

// Each row's second line: the goal's weight and the range it asks of today.
// Background detail, so a failure here stays quiet.
const { data: todayStatuses } = useFetch<dataGoalStatusType[]>("/api/composite/goals");

function detailLabel(goal: Goal): string {
	const weight = `Weight ${Math.round(Number(goal.Weight) * 100)}%`;
	const today = todayStatuses.value?.find((status) => status.goalId === goal.Id);
	if (today == null) return weight;

	const { min, max } = today;
	if (min != null && max != null) return `${weight} · today ${formatHoursMinutes(min)}–${formatHoursMinutes(max)}`;
	if (min != null) return `${weight} · today at least ${formatHoursMinutes(min)}`;
	if (max != null) return `${weight} · today at most ${formatHoursMinutes(max)}`;
	return weight;
}
</script>
