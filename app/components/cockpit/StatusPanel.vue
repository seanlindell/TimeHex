<template>
	<aside aria-label="Status panel" class="hidden md:flex fixed inset-y-0 left-0 z-20 w-[300px] flex-col bg-muted border-r border-default">
		<div class="flex items-center justify-between gap-2 px-3 pt-3 pb-2.5">
			<NuxtLink to="/dashboard" class="text-lg font-bold text-primary tracking-tight leading-none focus-ring rounded-sm">TimeHex</NuxtLink>
			<UButton size="xs" color="neutral" variant="subtle" aria-label="Open command palette" @click="show">
				<span class="text-xs text-muted">Palette</span>
				<span class="inline-flex gap-0.5" aria-hidden="true"><UKbd value="meta" size="sm" variant="subtle" /><UKbd value="k" size="sm" variant="subtle" /></span>
			</UButton>
		</div>

		<div class="px-3 pb-3">
			<CurrentFlow />
		</div>

		<div class="flex-1 min-h-0 overflow-y-auto border-t border-default px-3 py-3">
			<CockpitDayGauges />
		</div>

		<div class="border-t border-default p-2 flex flex-col gap-1.5">
			<CockpitPanelNav />
			<div class="flex items-center justify-between gap-2 px-2 pt-1.5 border-t border-default">
				<span class="text-xs text-muted truncate">{{ user?.username }}</span>
				<div class="flex items-center gap-0.5">
					<ColorModeButton />
					<UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-log-out" aria-label="Logout" @click="logout" />
				</div>
			</div>
		</div>
	</aside>
</template>

<script setup lang="ts">
/**
 * The left status panel: the timer instrument on top, today's gauges in the
 * middle, navigation and the account at the foot. Fixed and full height on
 * every page while logged in, the way a cockpit keeps its primary instruments
 * in view whatever you are doing. Below `md` it gives way to the mobile bar.
 */
const { user, clear } = useUserSession();
const { show } = useCommandPalette();

async function logout() {
	await clear();
	await navigateTo("/login");
}
</script>
