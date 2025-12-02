<template>
	<div class="flex gap-2 flex-wrap">
		<div v-for="goal in goals" :key="goal.id">

			<div :style="{ borderColor: goal.color }" class="p-2 rounded-xl border-4 m-4">
				<div class="flex items-center justify-between gap-3">
					<div class="flex flex-col gap-4">
						<div class="md:text-5xl text-2xl font-bold" :style="'color: ' + goal.color">{{ goal.code }}</div>
						<div class="lg:text-2xl md:text-xl text-sm font-bold">{{ goal.name }}</div>
					</div>
					
					<div class="flex gap-4 justify-end items-center">
						<Icon class="cursor-pointer" name="i-heroicons:pencil-square" :size="iconSize" @click="navigateTo(`/goal/${goal.id}`)" />
						<!-- <Icon name="i-heroicons:trash" :size="iconSize" /> -->
					</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
const { data: goals, refresh } = useFetch("/api/goal/all");

const iconSize = computed(() => (window !== undefined && window.innerWidth > 768 ? 50 : 25));

</script>
