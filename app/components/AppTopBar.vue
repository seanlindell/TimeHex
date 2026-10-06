<template>
	<header class="sticky top-0 z-20 border-b border-default bg-default">
		<div class="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4 md:px-6">
			<BrandWordmark />

			<nav aria-label="Main" class="hidden md:flex items-center gap-0.5">
				<NuxtLink
					v-for="item in primary"
					:key="item.to"
					:to="item.to"
					:class="[navClass, item.active ? navActiveClass : navIdleClass]"
					:aria-current="item.active ? 'page' : undefined"
				>
					{{ item.label }}
				</NuxtLink>

				<UDropdownMenu :items="libraryItems" :content="{ align: 'start', sideOffset: 6 }">
					<button
						type="button"
						:class="[navClass, libraryActive ? navActiveClass : navIdleClass, 'inline-flex items-center gap-1']"
						:aria-current="libraryActive ? 'page' : undefined"
					>
						Library
						<UIcon name="i-lucide-chevron-down" class="size-3.5" aria-hidden="true" />
					</button>
				</UDropdownMenu>
			</nav>

			<div class="ml-auto flex items-center gap-1">
				<UDropdownMenu :items="accountItems" :content="{ align: 'end', sideOffset: 6 }">
					<UButton
						color="neutral"
						variant="ghost"
						icon="i-lucide-circle-user-round"
						:label="user?.username"
						:aria-label="user?.username ? undefined : 'Account menu'"
						class="max-w-48 [&>span]:truncate"
					/>
				</UDropdownMenu>
			</div>
		</div>
	</header>
</template>

<script lang="ts" setup>
import type { DropdownMenuItem } from "@nuxt/ui";

const { user, clear } = useUserSession();
const route = useRoute();
const colorMode = useColorMode();

const navClass = "rounded-md px-3 py-1.5 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const navIdleClass = "text-muted hover:text-highlighted hover:bg-elevated";
const navActiveClass = "text-primary bg-primary/8";

const primary = computed(() => [
	{ label: "Today", to: "/today", active: route.path === "/today" || route.path.startsWith("/day/") },
	{ label: "Month", to: "/monthreport", active: route.path === "/monthreport" },
	{ label: "Insights", to: "/dashboard", active: route.path === "/dashboard" },
]);

const libraryActive = computed(() => /^\/(buckets?|goals?|tags?|entryquery)(\/|$)/.test(route.path));

const libraryItems: DropdownMenuItem[] = [
	{ label: "Buckets", icon: "i-lucide-archive", to: "/buckets" },
	{ label: "Goals", icon: "i-lucide-target", to: "/goals" },
	{ label: "Tags", icon: "i-lucide-tag", to: "/tags" },
	{ label: "Entry Query", icon: "i-lucide-search", to: "/entryquery" },
];

const isDark = computed(() => colorMode.value === "dark");

const accountItems = computed<DropdownMenuItem[][]>(() => [
	[{ label: user.value?.username ?? "Account", type: "label" }],
	[
		{ label: "Settings", icon: "i-lucide-settings", to: "/settings" },
		{
			label: isDark.value ? "Light mode" : "Dark mode",
			icon: isDark.value ? "i-lucide-sun" : "i-lucide-moon",
			onSelect: () => { colorMode.preference = isDark.value ? "light" : "dark"; },
		},
	],
	[{ label: "Log out", icon: "i-lucide-log-out", onSelect: logout }],
]);

async function logout() {
	await clear();
	navigateTo("/login");
}
</script>
