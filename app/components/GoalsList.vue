<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<div v-for="goal in goals" :key="goal.Id">

			<div :style="{ borderColor: goal.Color }" class="md:p-2 rounded-xl border-4 md:m-3 cursor-pointer hover:bg-elevated" @click="navigateTo(`/goal/${goal.Id}`)">
				<div class="flex items-center justify-between gap-1">
					<div class="flex flex-col gap-2 p-3 md:min-w-40 min-w-27">
						<div class="md:text-5xl text-2xl font-bold text-center" :style="'color: ' + goal.Color">{{ goal.Code }}</div>
						<div class="lg:text-2xl md:text-xl text-sm font-bold text-center">{{ goal.Name }}</div>
					</div>

					<div v-if="goal.Favorite" class="flex gap-4 justify-end items-center">
						<Icon :style="{color: goal.Color}" class="cursor-pointer" name="i-heroicons-solid:star" :size="iconSize" @click="navigateTo(`/goal/${goal.Id}`)" />
					</div>
					<div v-else class="flex gap-4 justify-end items-center">
						<Icon :style="{color: goal.Color}" class="cursor-pointer" name="i-heroicons:star" :size="iconSize" @click="navigateTo(`/goal/${goal.Id}`)" />
					</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { Goal } from "~~/shared/types/service/Goal";

const { watchFetchError } = useApi();
const { data: goals, error: goalsError } = useFetch<Goal[]>("/api/goal/all");
watchFetchError(goalsError, "Couldn't load goals");

const iconSize = computed(() => (window !== undefined && window.innerWidth > 768 ? 50 : 25));

</script>
