<template>
	<div class="min-h-dvh">
		<CockpitStatusPanel />
		<CockpitMobileStatusBar />

		<div class="md:pl-[300px] pb-16 md:pb-0">
			<main class="mx-auto w-full max-w-[1320px] px-4 py-4 md:px-8 md:py-6">
				<slot />
			</main>
		</div>

		<CockpitMobileBottomNav />
		<CockpitCommandPalette />
		<TimezoneMismatchPrompt />
	</div>
</template>

<script lang="ts" setup>
// The logged-in shell: a fixed status panel on the left (the mobile bar and
// bottom navigation below `md`), the page in the remaining width, and the
// command palette one keypress away on every page.
const { loggedIn } = useUserSession();
const { show } = useCommandPalette();

if (!loggedIn.value) {
	navigateTo("/login");
}

defineShortcuts({
	meta_d: () => navigateTo("/dashboard"),
	meta_b: () => navigateTo("/buckets"),
	meta_g: () => navigateTo("/goals"),
	meta_k: () => show(),
});
</script>
