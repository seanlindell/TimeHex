<template>
	<div class="grid grid-cols-2 gap-2 max-w-xs" aria-hidden="true">
		<div
			v-for="day in DAYS" :key="day.day"
			class="relative overflow-hidden rounded-xl border-2 border-default px-3 py-2"
			:style="dayCellTint(variant, day.percentage)"
		>
			<DayCellChrome :variant="variant" :percentage="day.percentage" />
			<div class="text-xs font-bold text-muted mb-1">{{ day.day }}</div>
			<DayCompletion :percentage="day.percentage" :variant="variant" />
		</div>
	</div>
</template>

<script setup lang="ts">
import type { DayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";
import { dayCellTint } from "~/utils/dayCellTint";

defineProps<{ variant: DayCompletionStyle }>();

const DAYS = [{ day: 7, percentage: 71.88 }, { day: 8, percentage: 100 }];
</script>
