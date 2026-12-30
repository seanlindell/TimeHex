<template>
	<div ref="root" class="flex flex-wrap items-center gap-1.5" role="group" :aria-label="scope ? `${scope} ${limit}` : limit === 'minimum' ? 'Minimum' : 'Maximum'">
		<span class="w-8 shrink-0 font-semibold text-sm">{{ limit === "minimum" ? "Min" : "Max" }}</span>
		<template v-if="duration !== null">
			<InputDuration v-model="duration" />
			<UButton
				type="button"
				color="error"
				variant="outline"
				icon="i-lucide-x"
				size="sm"
				:aria-label="scope ? `Remove the ${limit} for ${scope}` : `Remove the ${limit}`"
				@click="change(null)"
			/>
		</template>
		<UButton v-else type="button" color="neutral" variant="outline" size="lg" icon="i-lucide-plus" @click="change(0)">
			Set a {{ limit }}<span v-if="scope" class="sr-only"> for {{ scope }}</span>
		</UButton>
	</div>
</template>

<script setup lang="ts">
defineProps<{
	limit: "minimum" | "maximum"
	/** What the limit belongs to, when a form shows several: it tells their controls apart by name. */
	scope?: string
}>();
const duration = defineModel<number | null>({ required: true });
const root = ref<HTMLElement | null>(null);

/** The pressed button goes away, so focus moves to what takes its place. */
async function change(value: number | null) {
	duration.value = value;
	await nextTick();
	root.value?.querySelector<HTMLElement>(value === null ? "button" : "[role=spinbutton]")?.focus();
}
</script>
