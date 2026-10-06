<template>
	<nav aria-label="Main" class="md:hidden fixed inset-x-0 bottom-0 z-30 border-t border-default bg-default pb-[env(safe-area-inset-bottom)]">
		<ul class="grid h-(--tabbar-height) grid-cols-4">
			<li v-for="item in tabs" :key="item.to" class="flex">
				<NuxtLink
					:to="item.to"
					:class="[tabClass, item.active ? 'text-primary' : 'text-muted']"
					:aria-current="item.active ? 'page' : undefined"
				>
					<UIcon :name="item.icon" class="size-5" aria-hidden="true" />
					<span>{{ item.label }}</span>
				</NuxtLink>
			</li>
			<li class="flex">
				<UDropdownMenu :items="libraryItems" :content="{ side: 'top', align: 'end', sideOffset: 8 }">
					<button type="button" :class="[tabClass, libraryActive ? 'text-primary' : 'text-muted']" :aria-current="libraryActive ? 'page' : undefined">
						<UIcon name="i-lucide-library" class="size-5" aria-hidden="true" />
						<span>Library</span>
					</button>
				</UDropdownMenu>
			</li>
		</ul>
	</nav>
</template>

<script lang="ts" setup>
import type { DropdownMenuItem } from "@nuxt/ui";

const route = useRoute();

const tabClass = "flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

const tabs = computed(() => [
	{ label: "Today", to: "/today", icon: "i-lucide-sun", active: route.path === "/today" || route.path.startsWith("/day/") },
	{ label: "Month", to: "/monthreport", icon: "i-lucide-calendar-days", active: route.path === "/monthreport" },
	{ label: "Insights", to: "/dashboard", icon: "i-lucide-chart-no-axes-column", active: route.path === "/dashboard" },
]);

const libraryActive = computed(() => /^\/(buckets?|goals?|tags?|entryquery)(\/|$)/.test(route.path));

const libraryItems: DropdownMenuItem[] = [
	{ label: "Buckets", icon: "i-lucide-archive", to: "/buckets" },
	{ label: "Goals", icon: "i-lucide-target", to: "/goals" },
	{ label: "Tags", icon: "i-lucide-tag", to: "/tags" },
	{ label: "Entry Query", icon: "i-lucide-search", to: "/entryquery" },
];
</script>
