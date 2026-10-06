<template>
	<div class="flex flex-col gap-4 max-w-[36rem]">
		<div>
			<h1 class="text-xl font-semibold">{{ title }}</h1>
			<p v-if="description" class="text-sm text-muted mt-1">{{ description }}</p>
		</div>

		<div class="panel p-4 flex flex-col gap-4">
			<slot />
		</div>

		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap items-center gap-2">
				<slot name="actions" />
			</div>
			<div v-if="$slots.danger" class="flex items-center gap-2 pl-3 border-l border-default">
				<slot name="danger" />
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
/**
 * The one form layout every editor shares: a title, the fields in a panel with
 * labels above them, and the actions beneath — the destructive one set apart
 * on the right behind a line.
 */
defineProps<{
	title: string;
	description?: string;
}>();
</script>
