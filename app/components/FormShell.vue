<template>
	<div class="max-w-[36rem]">
		<p v-if="context" class="text-sm text-muted">{{ context }}</p>
		<h1 class="display text-2xl md:text-3xl font-semibold text-highlighted">{{ title }}</h1>
		<p v-if="description" class="mt-1 text-sm text-muted">{{ description }}</p>

		<div class="mt-6 surface space-y-5 p-5 md:p-6">
			<slot />
		</div>

		<div v-if="$slots.actions" class="mt-5 flex flex-wrap items-center gap-3">
			<slot name="actions" />
		</div>

		<div v-if="$slots.danger" class="mt-10 border-t border-default pt-5">
			<slot name="danger" />
		</div>
	</div>
</template>

<script setup lang="ts">
// The one form layout: label above field, a narrow column, actions at the
// bottom, and anything destructive below a rule of its own.
withDefaults(defineProps<{
	title: string;
	context?: string;
	description?: string;
}>(), { context: undefined, description: undefined });
</script>
