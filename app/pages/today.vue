<template>
	<div>
		<h1 class="sr-only">Today</h1>
		<p class="py-10 text-sm text-muted">Opening today…</p>
	</div>
</template>

<script setup lang="ts">
// "Today" is the account's day, not the device's. This route renders on the
// client only (nuxt.config.ts), where the saved timezone can be awaited before
// the day is chosen; then it hands over to the real page.
const { todayDateString, whenLoaded } = useAccountTimezone();

onMounted(async () => {
	await whenLoaded();
	await navigateTo(`/day/${todayDateString.value}`, { replace: true });
});
</script>
