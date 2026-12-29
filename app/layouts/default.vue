<template>
	<div data-app-shell class="flex min-h-dvh flex-col md:flex-row bg-(--th-shell)">
		<MainSidebar />
		<!-- min-w-0: one long line (the running timer's description) would otherwise make every page wider than the screen. -->
		<div class="min-w-0 flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-12">
			<MainHeader />
			<main class="mx-auto w-full max-w-7xl px-3 sm:px-5 lg:px-8 pt-4 md:pt-7">
				<ForgottenTimerGuard v-if="loggedIn" />
				<LiveDataRefresh v-if="loggedIn" />
				<slot />
			</main>
		</div>
		<MobileTabBar v-if="loggedIn" />
		<TimezoneMismatchPrompt />
	</div>
</template>

<script lang="ts" setup>
const { loggedIn } = useUserSession();

defineShortcuts({
	meta_d: () => navigateTo("/dashboard"),
	meta_b: () => navigateTo("/buckets"),
	meta_g: () => navigateTo("/goals"),
});
</script>
