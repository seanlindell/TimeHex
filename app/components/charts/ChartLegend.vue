<template>
	<div class="flex flex-wrap justify-center gap-x-4 gap-y-1 max-w-full readout">
		<span
			v-for="category in categories"
			:key="category.Label"
			class="flex items-center gap-1.5 text-sm"
		>
			<span
				class="size-2 rounded-full shrink-0"
				:style="{ backgroundColor: category.Color }"
			/>
			{{ category.Label }}
		</span>
	</div>
</template>

<script setup lang="ts">
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

// Rendered as HTML rather than through echarts so it can wrap freely below the
// chart instead of eating into the plot area.
defineProps<{ categories: ChartCategory[] }>();
</script>
