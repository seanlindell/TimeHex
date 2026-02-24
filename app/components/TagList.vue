<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<div v-for="tag in tags" :key="tag.id">

			<div :style="{ borderColor: tag.color }" class="md:p-2 rounded-xl border-4 md:m-3 cursor-pointer hover:bg-elevated" @click="navigateTo(`/tag/${tag.id}`)">
				<div class="flex items-center justify-between gap-5 m-2">
                    <div class="md:text-5xl text-2xl font-bold text-center" :style="'color: ' + tag.color">{{ tag.name }}</div>
					
					<div class="flex gap-4 justify-end items-center">
						<Icon :style="{color: tag.color}" class="cursor-pointer" name="i-heroicons:tag-solid" :size="iconSize" @click="navigateTo(`/tag/${tag.id}`)" />
					</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
const { data: tags } = useFetch("/api/tag/all");

const { width } = useWindowSize();

const iconSize = computed(() => (width.value > 768 ? 50 : 25));   
</script>