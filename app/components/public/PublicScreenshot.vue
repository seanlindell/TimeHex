<template>
	<div>
		<!-- Both themes are in the markup, because the server can't know which one the
		     browser uses. `loading="lazy"` keeps the hidden one from being downloaded,
		     as long as no prefetch hint asks for it (`build:manifest` in nuxt.config.ts). -->
		<img
			v-for="mode in (['light', 'dark'] as const)"
			:key="mode"
			:src="files[`../../assets/screenshots/${name}-${mode}.webp`]"
			:alt="alt"
			:width="width"
			:height="height"
			loading="lazy"
			decoding="async"
			class="w-full h-auto border border-gray-200 dark:border-gray-700"
			:class="[rounded, mode === 'light' ? 'dark:hidden' : 'hidden dark:block']"
		>
	</div>
</template>

<script lang="ts" setup>
// Pictures of the real app holding sample data (app/assets/screenshots), one
// per color mode. Never put a real account's data in one.
withDefaults(
	defineProps<{ name: string; alt: string; width: number; height: number; rounded?: string }>(),
	{ rounded: "rounded-xl" },
);

const files = import.meta.glob<string>("../../assets/screenshots/*.webp", { eager: true, query: "?url", import: "default" });
</script>
