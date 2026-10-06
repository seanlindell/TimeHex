<template>
	<div class="min-h-dvh flex flex-col">
		<AppTopBar />
		<main class="flex-1 w-full max-w-7xl mx-auto px-4 md:px-6 pt-5 md:pt-8 pb-[calc(var(--dock-height)+var(--tabbar-height)+1.5rem)] md:pb-[calc(var(--dock-height)+2rem)]">
			<slot />
		</main>
		<TimerDock />
		<MobileTabBar />
		<TimezoneMismatchPrompt />
	</div>
</template>

<script lang="ts" setup>
const { loggedIn } = useUserSession();

if (!loggedIn.value) {
	navigateTo("/login");
}

// Chords, so none of them collide with what the browser already owns.
defineShortcuts({
	"g-t": () => navigateTo("/today"),
	"g-m": () => navigateTo("/monthreport"),
	"g-i": () => navigateTo("/dashboard"),
	"g-b": () => navigateTo("/buckets"),
	"g-g": () => navigateTo("/goals"),
});
</script>
