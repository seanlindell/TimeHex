<template>
	<!-- How the time counted by goals divides between them. Goals can count the same entry, so this is a share of their sum, not of the day. -->
	<div v-if="total > 0">
		<h3 class="text-sm font-semibold text-muted">Share of goal time</h3>
		<div class="flex gap-0.5 h-2 mt-2 rounded-full overflow-hidden" aria-hidden="true">
			<span v-for="goal in shares" :key="goal.goalId" class="swatch min-w-0.5" :style="{ flexGrow: goal.duration, flexBasis: 0, backgroundColor: goal.color }" />
		</div>
		<ul class="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm tabular-nums">
			<li v-for="goal in shares" :key="goal.goalId">
				<span class="ink font-extrabold" :style="{ '--ink': goal.color }">{{ goal.code }}</span>{{ " " }}<span class="sr-only">{{ goal.name }} </span>{{ Math.round((goal.duration / total) * 100) }}%
			</li>
		</ul>
	</div>
</template>

<script setup lang="ts">
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

const props = defineProps<{ goals: dataGoalStatusType[] }>();

const total = computed(() => props.goals.reduce((sum, goal) => sum + goal.duration, 0));
const shares = computed(() => props.goals.filter((goal) => goal.duration > 0).sort((a, b) => b.duration - a.duration));
</script>
