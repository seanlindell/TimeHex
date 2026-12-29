<template>
	<nav aria-label="Main" class="md:hidden fixed inset-x-0 bottom-0 z-11 bg-default border-t border-default pb-[env(safe-area-inset-bottom)]">
		<ul class="grid grid-cols-5">
			<li v-for="item in tabs" :key="item.label">
				<NuxtLink :to="item.to" :aria-label="item.label" :aria-current="isCurrent(item) ? 'page' : undefined" :class="[tabClass, isCurrent(item) ? 'text-primary' : 'text-muted']">
					<Icon :name="item.icon" class="text-[1.4rem]" aria-hidden="true" />
					<span class="text-[0.7rem] font-semibold">{{ item.short }}</span>
				</NuxtLink>
			</li>
			<li>
				<USlideover v-model:open="open" side="bottom" title="More" description="Buckets, tags, search and settings." :ui="{ content: 'rounded-t-2xl', description: 'sr-only' }">
					<button type="button" :class="[tabClass, 'w-full cursor-pointer', moreIsCurrent ? 'text-primary' : 'text-muted']">
						<Icon name="i-lucide-menu" class="text-[1.4rem]" aria-hidden="true" />
						<span class="text-[0.7rem] font-semibold">More</span>
					</button>
					<template #body>
						<ul class="grid grid-cols-2 gap-3 pb-[env(safe-area-inset-bottom)]">
							<li v-for="item in more" :key="item.label">
								<NuxtLink :to="item.to" :aria-current="isCurrent(item) ? 'page' : undefined" class="flex items-center gap-3 p-4 rounded-xl border-2 border-default font-semibold text-highlighted aria-[current=page]:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
									<Icon :name="item.icon" class="text-xl text-primary" aria-hidden="true" />{{ item.label }}
								</NuxtLink>
							</li>
						</ul>
					</template>
				</USlideover>
			</li>
		</ul>
	</nav>
</template>

<script lang="ts" setup>
import { mainNavigation, type NavItem } from "~/utils/navigation";

const tabClass = "flex flex-col items-center justify-center gap-0.5 h-14 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

const { todayDateString } = useAccountTimezone();
const pages = computed(() => mainNavigation(todayDateString.value));
const tabs = computed(() => {
	const [dashboard, day, month] = pages.value.track as [NavItem, NavItem, NavItem];
	const goals = pages.value.organize[0]!;
	return [{ ...dashboard, short: "Home" }, { ...day, short: "Day" }, { ...month, short: "Month" }, { ...goals, short: "Goals" }];
});
const more = computed<NavItem[]>(() => [
	...pages.value.organize.slice(1),
	pages.value.track[3]!,
	{ label: "Settings", icon: "i-lucide-settings", to: "/settings", match: /^\/settings/ },
]);

const route = useRoute();
const isCurrent = (item: NavItem) => item.match.test(route.path);
const moreIsCurrent = computed(() => more.value.some(isCurrent));

const open = ref(false);
watch(() => route.fullPath, () => { open.value = false; });
</script>
