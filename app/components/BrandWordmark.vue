<template>
	<NuxtLink
		:to="to"
		class="inline-flex items-center gap-2 rounded-md display text-lg font-semibold text-highlighted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		aria-label="TimeHex"
	>
		<!-- The hexagon is brand artwork, painted in the one brand colour. -->
		<svg viewBox="0 0 24 24" class="size-5 text-primary" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linejoin="round">
			<path d="M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5Z" />
			<path d="M12 7.5v9M8.2 9.7v4.6M15.8 9.7v4.6" stroke-linecap="round" />
		</svg>
		<span aria-hidden="true">TimeHex</span>
	</NuxtLink>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ to?: string }>(), { to: "/today" });
</script>
