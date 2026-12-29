<template>
	<!-- Three sample days in the chosen style, so the choice can be seen before it is saved. -->
	<div class="grid grid-cols-3 gap-2 max-w-md" aria-hidden="true">
		<div v-for="day in DAYS" :key="day.day" class="relative overflow-hidden rounded-xl border-3 border-default p-2 min-h-24" :style="dayCellTint(variant, day.percentage)">
			<DayCellChrome :variant="variant" :percentage="day.percentage" />
			<div class="font-semibold mb-1.5">{{ day.day }}</div>
			<DayCompletion :percentage="day.percentage" :variant="variant" />
		</div>
	</div>
</template>

<script setup lang="ts">
import type { DayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";
import { dayCellTint } from "~/utils/dayCellTint";

defineProps<{ variant: DayCompletionStyle }>();

const DAYS = [{ day: 7, percentage: 100 }, { day: 8, percentage: 71.88 }, { day: 9, percentage: 28.5 }];
</script>
