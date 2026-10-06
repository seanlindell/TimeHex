<template>
	<div class="flex-1 flex flex-col items-center justify-center p-4">
		<div class="w-full max-w-sm flex flex-col gap-4">
			<div class="flex items-center justify-between">
				<NuxtLink to="/" class="text-lg font-bold text-primary leading-none focus-ring rounded-sm">TimeHex</NuxtLink>
				<ColorModeButton />
			</div>
			<div class="panel relative overflow-hidden p-5 flex flex-col gap-4">
				<div class="absolute inset-x-0 top-0 h-0.5 bg-primary" aria-hidden="true" />
				<div>
					<h1 class="text-xl font-semibold">{{ title }}</h1>
					<p v-if="description" class="text-sm text-muted mt-1">{{ description }}</p>
				</div>
				<slot />
			</div>
			<div v-if="$slots.footer" class="text-center text-sm text-muted flex flex-col gap-1">
				<slot name="footer" />
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
/** The small centred panel the auth screens share: wordmark above, title and fields inside, links below. */
defineProps<{
	title: string;
	description?: string;
}>();
</script>
