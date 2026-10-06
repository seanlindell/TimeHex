<template>
	<nav aria-label="Main" class="md:hidden fixed bottom-0 inset-x-0 z-20 bg-muted border-t border-default pb-[env(safe-area-inset-bottom)]">
		<div class="grid grid-cols-5 h-14">
			<ULink
				v-for="item in items"
				:key="item.to"
				raw
				:to="item.to"
				:active="isActive(item)"
				active-class="text-primary"
				class="flex flex-col items-center justify-center gap-0.5 text-[11px] leading-none text-muted hover:text-highlighted focus-ring rounded-sm"
			>
				<UIcon :name="item.icon" class="size-5" aria-hidden="true" />
				<span>{{ item.label }}</span>
			</ULink>

			<UDropdownMenu :items="moreItems" :content="{ side: 'top', align: 'end' }">
				<button
					type="button"
					class="flex flex-col items-center justify-center gap-0.5 text-[11px] leading-none text-muted hover:text-highlighted focus-ring rounded-sm cursor-pointer"
					:class="{ 'text-primary': moreActive }"
					aria-label="More pages and account"
				>
					<UIcon name="i-lucide-ellipsis" class="size-5" aria-hidden="true" />
					<span>More</span>
				</button>
			</UDropdownMenu>
		</div>
	</nav>
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";

/**
 * The phone's navigation bar: the four pages a day revolves around, and a
 * menu for the catalog, settings, the colour mode and logout.
 */
const route = useRoute();
const { clear } = useUserSession();
const colorMode = useColorMode();

// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();

type NavItem = { label: string; to: string; icon: string; prefix?: string };

const items = computed<NavItem[]>(() => [
	{ label: "Dashboard", to: "/dashboard", icon: "i-lucide-layout-dashboard" },
	{ label: "Day", to: `/day/${todayDateString.value}`, icon: "i-lucide-sun", prefix: "/day/" },
	{ label: "Month", to: "/monthreport", icon: "i-lucide-calendar-days" },
	{ label: "Query", to: "/entryquery", icon: "i-lucide-search" },
]);

function isActive(item: NavItem): boolean {
	if (item.prefix) return route.path.startsWith(item.prefix);
	return route.path === item.to;
}

const morePaths = ["/buckets", "/goals", "/tags", "/settings"];
const moreActive = computed(() => morePaths.includes(route.path));

const moreItems = computed<DropdownMenuItem[][]>(() => [
	[
		{ label: "Buckets", icon: "i-lucide-archive", to: "/buckets" },
		{ label: "Goals", icon: "i-lucide-target", to: "/goals" },
		{ label: "Tags", icon: "i-lucide-tag", to: "/tags" },
		{ label: "Settings", icon: "i-lucide-settings", to: "/settings" },
	],
	[
		{
			label: colorMode.value === "dark" ? "Daylight panel" : "Dark panel",
			icon: colorMode.value === "dark" ? "i-lucide-sun" : "i-lucide-moon",
			onSelect: () => { colorMode.preference = colorMode.value === "dark" ? "light" : "dark"; },
		},
		{
			label: "Logout",
			icon: "i-lucide-log-out",
			onSelect: async () => {
				await clear();
				await navigateTo("/login");
			},
		},
	],
]);
</script>
