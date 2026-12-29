<template>
	<!-- On a very short screen (a phone on its side, 400% zoom) it scrolls with the page instead of covering it. -->
	<nav aria-label="Main" class="tab-bar md:hidden fixed inset-x-0 bottom-0 z-11 bg-default border-t border-default px-1 pt-1">
		<ul class="grid grid-cols-5">
			<li v-for="item in tabs" :key="item.label">
				<NuxtLink
					:to="item.to"
					:aria-label="item.label"
					:aria-current="route.path === item.to ? 'page' : isCurrent(item) ? 'true' : undefined"
					:class="[tabClass, isCurrent(item) ? 'bg-primary/10 text-primary' : 'text-muted']"
				>
					<Icon :name="item.icon" class="text-xl" aria-hidden="true" />
					{{ item.short }}
				</NuxtLink>
			</li>
			<li>
				<USlideover v-model:open="open" side="bottom" title="Menu" description="Buckets, tags, search and settings." :ui="{ content: 'rounded-t-2xl', description: 'sr-only' }">
					<button type="button" :class="[tabClass, 'w-full cursor-pointer', menuIsCurrent || open ? 'bg-primary/10 text-primary' : 'text-muted']">
						<Icon name="i-lucide-menu" class="text-xl" aria-hidden="true" />
						Menu
					</button>
					<template #body>
						<ul class="grid grid-cols-2 gap-3 pb-[env(safe-area-inset-bottom)]">
							<li v-for="item in menu" :key="item.label">
								<!-- Closed here too: a link to the page already open changes no route. -->
								<NuxtLink :to="item.to" :aria-current="isCurrent(item) ? 'true' : undefined" class="flex items-center gap-3 p-4 rounded-xl border-2 border-default font-semibold text-highlighted aria-[current=true]:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" @click="open = false">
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
import { mainNavigation, settingsNavigation, type NavItem } from "~/utils/navigation";

const tabClass = "flex flex-col items-center justify-center gap-0.5 h-13 rounded-xl text-[0.7rem] font-bold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

// The one page under Organize with a tab of its own.
const GOALS = "/goals";

const { todayDateString } = useAccountTimezone();
const pages = computed(() => mainNavigation(todayDateString.value));
const tabs = computed(() => {
	const [dashboard, day, month] = pages.value.track as [NavItem, NavItem, NavItem];
	const goals = pages.value.organize.find((item) => item.to === GOALS)!;
	return [{ ...dashboard, short: "Dashboard" }, { ...day, short: "Day" }, { ...month, short: "Month" }, { ...goals, short: "Goals" }];
});
const menu = computed<NavItem[]>(() => [...pages.value.organize.filter((item) => item.to !== GOALS), pages.value.track[3]!, settingsNavigation]);

const route = useRoute();
const isCurrent = (item: NavItem) => item.match.test(route.path);
const menuIsCurrent = computed(() => menu.value.some(isCurrent));

const open = ref(false);
watch(() => route.fullPath, () => { open.value = false; });
</script>

<style scoped>
.tab-bar {
	padding-bottom: max(0.25rem, env(safe-area-inset-bottom));
}

@media (height <= 25rem) {
	.tab-bar {
		position: static;
	}
}
</style>
