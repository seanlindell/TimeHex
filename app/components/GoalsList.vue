<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<div v-for="goal in goals" :key="goal.id">

			<div :style="{ borderColor: goal.color }" class="md:p-2 rounded-xl border-4 md:m-3 cursor-pointer hover:bg-gray-800" @click="navigateTo(`/goal/${goal.id}`)">
				<div class="flex items-center justify-between gap-1">
					<div class="flex flex-col gap-2 p-3 md:min-w-40 min-w-27">
						<div class="md:text-5xl text-2xl font-bold text-center" :style="'color: ' + goal.color">{{ goal.code }}</div>
						<div class="lg:text-2xl md:text-xl text-sm font-bold text-center">{{ goal.name }}</div>
					</div>
					
					<div class="flex gap-4 justify-end items-center" v-if="goal.favorite">
						<Icon :style="{color: goal.color}" class="cursor-pointer" name="i-heroicons-solid:star" :size="iconSize" @click="navigateTo(`/goal/${goal.id}`)" />
					</div>
					<div class="flex gap-4 justify-end items-center" v-else>
						<Icon :style="{color: goal.color}" class="cursor-pointer" name="i-heroicons:star" :size="iconSize" @click="navigateTo(`/goal/${goal.id}`)" />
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
