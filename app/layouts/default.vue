<template>
	<main class="w-full flex h-full">
		<MainSidebar />
		<div class="flex-1 h-full pl-0 md:pl-50 pb-10">
			<MainHeader />
			<slot />
		</div>
		<TimezoneMismatchPrompt />
	</main>
</template>

<script lang="ts" setup>

defineShortcuts({
  'meta_d': () => navigateTo('/dashboard'),
  'meta_b': () => navigateTo('/buckets'),
  'meta_g': () => navigateTo('/goals'),
})

</script>

<style>

</style>
