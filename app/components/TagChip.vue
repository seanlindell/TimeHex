<template>
	<span
		class="ink inline-flex items-center gap-1 min-w-0 text-xs font-bold leading-none px-1.5 py-1 rounded-md"
		:style="{ '--ink': color, backgroundColor: `color-mix(in oklab, ${color} 13%, transparent)` }"
	><Icon name="i-lucide-tag" class="shrink-0" aria-hidden="true" /><slot /></span>
</template>

<script setup lang="ts">
defineProps<{ color: string }>();
</script>
