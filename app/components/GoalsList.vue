<template>
	<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
		<CatalogTile
			v-for="goal in goals"
			:key="goal.Id"
			:to="`/goal/${goal.Id}`"
			:code="goal.Code"
			:name="goal.Name"
			:color="goal.Color"
			:label="`Edit goal ${goal.Name}${goal.Favorite ? ' (favorite)' : ''}`"
		>
			<template #detail>Weight {{ Math.round(Number(goal.Weight) * 100) }}%</template>
			<template #trailing>
				<!-- Lucide has no solid star: the favourite is the same outline, filled. That needs the inline SVG, as the default CSS mask has no path to fill. -->
				<Icon name="i-lucide-star" mode="svg" :class="goal.Favorite ? '[&_path]:fill-current text-amber-500' : 'text-dimmed'" :size="20" aria-hidden="true" />
			</template>
		</CatalogTile>
		<NewTile to="/goal" text="New goal" label="Create goal" />
	</div>
</template>

<script setup lang="ts">
import type { Goal } from "~~/shared/types/service/Goal";

const { watchFetchError } = useApi();
const { data: goals, error: goalsError } = useFetch<Goal[]>("/api/goal/all");
watchFetchError(goalsError, "Couldn't load goals");
</script>
