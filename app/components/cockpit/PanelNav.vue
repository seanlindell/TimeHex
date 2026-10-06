<template>
	<nav aria-label="Main" class="flex flex-col gap-px">
		<ULink
			v-for="item in items"
			:key="item.to"
			raw
			:to="item.to"
			:active="isActive(item)"
			active-class="bg-elevated text-highlighted"
			class="flex items-center gap-2.5 px-2 py-1.5 rounded-sm text-sm text-default hover:bg-elevated hover:text-highlighted focus-ring transition-colors motion-reduce:transition-none"
		>
			<UIcon :name="item.icon" class="size-4 shrink-0 text-muted" aria-hidden="true" />
			<span class="flex-1">{{ item.label }}</span>
			<span v-if="item.key" class="inline-flex gap-0.5" aria-hidden="true">
				<UKbd value="meta" size="sm" variant="subtle" />
				<UKbd :value="item.key" size="sm" variant="subtle" />
			</span>
		</ULink>
	</nav>
</template>

<script setup lang="ts">
/**
 * The compact navigation list at the foot of the status panel, with the
 * keyboard shortcut at the right edge where one exists (the shortcuts are
 * registered by the layout and the timer instrument).
 */
const route = useRoute();

// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();

type NavItem = { label: string; to: string; icon: string; key?: string; prefix?: string };

const items = computed<NavItem[]>(() => [
	{ label: "Dashboard", to: "/dashboard", icon: "i-lucide-layout-dashboard", key: "d" },
	{ label: "Day", to: `/day/${todayDateString.value}`, icon: "i-lucide-sun", prefix: "/day/" },
	{ label: "Month", to: "/monthreport", icon: "i-lucide-calendar-days" },
	{ label: "Query", to: "/entryquery", icon: "i-lucide-search" },
	{ label: "Buckets", to: "/buckets", icon: "i-lucide-archive", key: "b" },
	{ label: "Goals", to: "/goals", icon: "i-lucide-target", key: "g" },
	{ label: "Tags", to: "/tags", icon: "i-lucide-tag" },
	{ label: "Settings", to: "/settings", icon: "i-lucide-settings" },
]);

function isActive(item: NavItem): boolean {
	if (item.prefix) return route.path.startsWith(item.prefix);
	return route.path === item.to;
}
</script>
