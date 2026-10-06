<template>
	<div class="panel overflow-hidden">
		<div class="catalog-grid px-3 py-1.5 text-xs text-muted border-b border-default" aria-hidden="true">
			<span />
			<span>Code</span>
			<span>Name</span>
			<span class="text-right">Weight</span>
			<span><span class="hidden sm:inline">Favourite</span></span>
			<span />
		</div>
		<ul v-if="goals && goals.length > 0" class="divide-y divide-muted">
			<li v-for="goal in goals" :key="goal.Id">
				<NuxtLink :to="`/goal/${goal.Id}`" class="catalog-grid items-center px-3 py-2 hover:bg-elevated focus-ring transition-colors motion-reduce:transition-none" :aria-label="`Edit goal ${goal.Name}${goal.Favorite ? ' (favourite)' : ''}`">
					<span class="size-3 rounded-sm shrink-0" :style="{ backgroundColor: goal.Color }" aria-hidden="true" />
					<span class="readout text-sm font-semibold" :style="{ color: goal.Color }">{{ goal.Code }}</span>
					<span class="text-sm text-highlighted truncate">{{ goal.Name }}</span>
					<span class="readout text-sm text-default text-right">{{ Math.round(Number(goal.Weight) * 100) }}%</span>
					<!-- Lucide has no solid star: the favourite is the same outline, filled. That needs the inline SVG, as the default CSS mask has no path to fill. -->
					<Icon name="i-lucide-star" mode="svg" :class="goal.Favorite ? 'text-primary [&_path]:fill-current' : 'text-dimmed'" :size="16" aria-hidden="true" />
					<UIcon name="i-lucide-chevron-right" class="size-4 text-dimmed justify-self-end" aria-hidden="true" />
				</NuxtLink>
			</li>
		</ul>
		<p v-else-if="goals" class="px-3 py-6 text-sm text-muted text-center">No goals yet.</p>
	</div>
</template>

<script setup lang="ts">
import type { Goal } from "~~/shared/types/service/Goal";

const { watchFetchError } = useApi();
const { data: goals, error: goalsError } = useFetch<Goal[]>("/api/goal/all");
watchFetchError(goalsError, "Couldn't load goals");
</script>

<style scoped>
.catalog-grid {
	display: grid;
	grid-template-columns: 1rem 4rem minmax(0, 1fr) 3.25rem 1rem 1.25rem;
	column-gap: 0.75rem;
}
@media (min-width: 640px) {
	.catalog-grid {
		grid-template-columns: 1rem 5rem minmax(0, 1fr) 4rem 4.5rem 1.5rem;
	}
}
</style>
