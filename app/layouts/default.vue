<template>
	<div class="w-full flex h-full">
		<MainSidebar />
		<!-- min-w-0: a flex item is otherwise never narrower than its content, so one long line (the running timer's description) made every page wider than the screen. -->
		<div class="flex-1 min-w-0 h-full pl-0 md:pl-50 pb-10">
			<MainHeader />
			<main>
				<ForgottenTimerGuard v-if="loggedIn" />
				<LiveDataRefresh v-if="loggedIn" />
				<slot />
			</main>
		</div>
		<TimezoneMismatchPrompt />
	</div>
</template>

<script lang="ts" setup>

const { loggedIn } = useUserSession();

defineShortcuts({
  'meta_d': () => navigateTo('/dashboard'),
  'meta_b': () => navigateTo('/buckets'),
  'meta_g': () => navigateTo('/goals'),
})

</script>

<style>

</style>
