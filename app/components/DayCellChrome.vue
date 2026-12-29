<template>
	<!-- The styles that colour the calendar cell itself rather than the number; see DayCompletion. The cell needs `relative overflow-hidden`. -->
	<div v-if="variant === 'top_stripe'" class="absolute inset-x-0 top-0 h-1.5" :style="{ backgroundColor: getGradientColor(percentage) }" aria-hidden="true" />
	<div v-else-if="variant === 'left_rail'" class="absolute left-0 inset-y-0 w-1.5 bg-accented" aria-hidden="true">
		<div class="absolute bottom-0 inset-x-0" :style="{ height: `${percentage}%`, backgroundColor: getGradientColor(percentage) }" />
	</div>
	<div v-else-if="variant === 'corner_dot'" class="absolute top-2 right-2 w-3 h-3 rounded-full" :style="{ backgroundColor: getGradientColor(percentage) }" aria-hidden="true" />
</template>

<script setup lang="ts">
import type { DayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";

defineProps<{ variant: DayCompletionStyle; percentage: number }>();
</script>
