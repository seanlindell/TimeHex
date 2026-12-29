<template>
	<section :id="id" :aria-labelledby="`${id}-title`" class="panel scroll-mt-24 p-5 sm:p-7 grid gap-x-10 gap-y-5 xl:grid-cols-[15rem_minmax(0,1fr)]" :class="{ 'border-error/50': danger }">
		<div>
			<h2 :id="`${id}-title`" class="display text-xl" :class="danger ? 'text-error' : 'text-highlighted'">{{ title }}</h2>
			<p v-if="description" class="mt-2 text-sm text-muted text-pretty max-w-prose">{{ description }}</p>
		</div>
		<div class="min-w-0 max-w-2xl space-y-5"><slot /></div>
	</section>
</template>

<script setup lang="ts">
defineProps<{ id: string; title: string; description?: string; danger?: boolean }>();
</script>
