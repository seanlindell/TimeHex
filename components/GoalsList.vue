<template>
	<div class="flex flex-col gap-2">
		<div v-for="goal in goals" :key="goal.id">
			<div
				class="flex items-space-between gap-x-2"
				:style="{ color: goal.color }"
			>
				<div>{{ goal.name }} - {{ goal.code }} - {{ goal.favorite ? "☆" : "" }}</div>
				<div>
					<UButton
						class=""
						:to="{ name: 'goal-id', params: { id: goal.id } }"
					>
						Edit Goal
					</UButton>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
const { data: goals, refresh } = useFetch("/api/goal/all");

</script>
