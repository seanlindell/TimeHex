<template>
	<div class="flex flex-col items-center text-center px-6 py-14 rounded-2xl border-2 border-dashed border-accented">
		<Icon :name="icon" class="text-4xl text-primary" aria-hidden="true" />
		<p class="display text-xl text-highlighted mt-4">{{ title }}</p>
		<p class="mt-2 text-muted max-w-[46ch]">{{ body }}</p>
		<div v-if="$slots.default" class="mt-5 flex flex-wrap justify-center gap-2"><slot /></div>
	</div>
</template>

<script setup lang="ts">
defineProps<{ icon: string; title: string; body: string }>();
</script>
