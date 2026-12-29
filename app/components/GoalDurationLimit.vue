<template>
	<div class="flex flex-wrap items-center gap-1.5" role="group" :aria-label="limit === 'minimum' ? 'Minimum' : 'Maximum'">
		<span class="w-8 shrink-0 font-semibold text-sm">{{ limit === "minimum" ? "Min" : "Max" }}</span>
		<template v-if="duration !== null">
			<InputDuration v-model="duration" type="number" />
			<UButton
				type="button"
				color="error"
				variant="outline"
				icon="i-lucide-x"
				size="sm"
				:aria-label="`Remove the ${limit}`"
				@click="duration = null"
			/>
		</template>
		<UButton v-else type="button" color="neutral" variant="outline" size="lg" icon="i-lucide-plus" @click="duration = 0">
			Set a {{ limit }}
		</UButton>
	</div>
</template>

<script setup lang="ts">
defineProps<{ limit: "minimum" | "maximum" }>();
const duration = defineModel<number | null>({ required: true });
</script>
