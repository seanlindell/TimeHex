<template>
	<!-- Sized by the text around it. The mark is the app's own icon file, so the two never part. -->
	<span class="display inline-flex items-center gap-[0.35em] text-highlighted">
		<img :src="logo" width="32" height="32" alt="" class="size-[1.2em] shrink-0">
		<span :class="{ 'sr-only nav-wide:not-sr-only': compactInNav }"><span class="text-primary">Time</span>Hex</span>
	</span>
</template>

<script setup lang="ts">
import { withAppBaseUrl } from "~~/shared/utils/appUrl";

defineProps<{
	/** In the sidebar: the mark alone while the sidebar shows icons only. */
	compactInNav?: boolean;
}>();

const logo = withAppBaseUrl("/favicon.svg", useRuntimeConfig().app.baseURL);
</script>
