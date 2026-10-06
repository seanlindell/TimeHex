<template>
	<div class="flex flex-col gap-2">
		<div class="flex h-3 w-full overflow-hidden rounded-sm bg-accented gap-px" role="img" :aria-label="ariaLabel">
			<div
				v-for="category in categories"
				:key="category.Label"
				:style="{ width: `${(category.Seconds / Math.max(1, total)) * 100}%`, backgroundColor: category.Color }"
				:title="`${category.Label}: ${formatDuration(category.Seconds)}`"
			/>
		</div>
		<ul class="flex flex-wrap gap-x-4 gap-y-1">
			<li v-for="category in categories" :key="category.Label" class="flex items-center gap-1.5 text-sm">
				<span class="size-2 rounded-full shrink-0" :style="{ backgroundColor: category.Color }" aria-hidden="true" />
				<span class="readout font-semibold" :style="{ color: category.Color }">{{ category.Label }}</span>
				<span class="readout text-muted">{{ formatDuration(category.Seconds) }}</span>
				<span class="readout text-xs text-dimmed">{{ Math.round((category.Seconds / Math.max(1, total)) * 100) }}%</span>
			</li>
		</ul>
	</div>
</template>

<script setup lang="ts">
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

/** A stacked composition bar: each bucket's share of the time, largest first. */
const props = defineProps<{ categories: ChartCategory[] }>();

const total = computed(() => props.categories.reduce((sum, category) => sum + category.Seconds, 0));

const ariaLabel = computed(() =>
	props.categories.length === 0
		? "No time tracked"
		: props.categories.map((category) => `${category.Label} ${formatDuration(category.Seconds)}`).join(", "),
);
</script>
