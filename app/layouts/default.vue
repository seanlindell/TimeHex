<template>
	<div class="min-h-dvh bg-default text-default">
		<div class="hidden md:block">
			<AppRail class="flex" />
		</div>

		<div class="md:pl-18 pb-28 md:pb-10">
			<main class="mx-auto w-full max-w-6xl px-4 pt-5 md:px-10 md:pt-8">
				<slot />
			</main>
		</div>

		<div class="md:hidden">
			<AppTabBar />
		</div>

		<ClientOnly>
			<TimerStartSheet />
		</ClientOnly>
		<TimezoneMismatchPrompt />
	</div>
</template>

<script lang="ts" setup>
const { loggedIn } = useUserSession();
const { show } = useTimerSheet();

if (!loggedIn.value) {
	navigateTo("/login");
}

defineShortcuts({
	meta_s: () => show(),
	meta_d: () => navigateTo("/dashboard"),
	meta_b: () => navigateTo("/buckets"),
	meta_g: () => navigateTo("/goals"),
});
</script>
