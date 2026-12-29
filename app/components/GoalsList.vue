<template>
	<div class="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3 sm:gap-4">
		<CatalogCard
			v-for="goal in goals"
			:key="goal.Id"
			:to="`/goal/${goal.Id}`"
			:label="`Edit goal ${goal.Code} ${goal.Name}${goal.Favorite ? ' (favorite)' : ''}`"
			:code="goal.Code"
			:name="goal.Name"
			:color="goal.Color"
		>
			<!-- Lucide has no solid star: the favourite is the same outline, filled. That needs the inline SVG, as the default CSS mask has no path to fill. -->
			<Icon :style="{ color: goal.Color }" name="i-lucide-star" mode="svg" class="shrink-0 text-2xl" :class="{ '[&_path]:fill-current': goal.Favorite }" aria-hidden="true" />
		</CatalogCard>
	</div>
	<EmptyState
		v-if="goals?.length === 0"
		icon="i-lucide-target"
		title="No goals yet"
		body="A goal says how much time a bucket should get in a day: at least, at most, or between the two. Each day is scored against them."
	/>
</template>

<script setup lang="ts">
import type { Goal } from "~~/shared/types/service/Goal";

const { watchFetchError } = useApi();
const { data: goals, error: goalsError } = useFetch<Goal[]>("/api/goal/all");
watchFetchError(goalsError, "Couldn't load goals");
</script>
