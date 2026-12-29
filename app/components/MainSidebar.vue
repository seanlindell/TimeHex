<template>
	<!--
		Labels on a wide window and icons on a medium one, until the button says
		otherwise. The choice lasts as long as the layout does and is stored
		nowhere. `data-nav` drives the `nav-wide:` variant (main.css), so the
		server renders the right form without knowing the window's width.
	-->
	<nav
		aria-label="Main"
		:data-nav="choice"
		class="hidden md:flex sticky top-0 h-dvh w-18 nav-wide:w-58 shrink-0 flex-col overflow-y-auto bg-default border-r border-default px-3 pb-3"
	>
		<div class="flex flex-col nav-wide:flex-row items-center nav-wide:justify-between gap-1 pt-3 nav-wide:pt-0 nav-wide:min-h-18 nav-wide:pl-2">
			<NuxtLink to="/dashboard" aria-label="TimeHex dashboard" class="flex rounded-lg p-1 text-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
				<TimeHexLogo compact-in-nav />
			</NuxtLink>
			<!-- One button per form: the server cannot know which one shows. -->
			<UTooltip text="Expand sidebar" :content="{ side: 'right' }">
				<UButton :class="choice === 'wide' ? 'hidden' : choice === 'auto' ? 'lg:hidden' : undefined" icon="i-lucide-panel-left-open" aria-label="Expand sidebar" aria-expanded="false" color="neutral" variant="outline" size="lg" @click="choose('wide', $event)" />
			</UTooltip>
			<UTooltip text="Collapse sidebar" :content="{ side: 'right' }">
				<UButton :class="choice === 'compact' ? 'hidden' : choice === 'auto' ? 'max-lg:hidden' : undefined" icon="i-lucide-panel-left-close" aria-label="Collapse sidebar" aria-expanded="true" color="neutral" variant="outline" size="lg" @click="choose('compact', $event)" />
			</UTooltip>
		</div>

		<div v-for="group in groups" :key="group.label" class="pt-4 last:mt-auto">
			<p v-if="group.label" class="hidden nav-wide:block px-3 pb-1.5 text-xs font-semibold text-muted">{{ group.label }}</p>
			<ul class="flex flex-col gap-1" :class="group.label ? undefined : 'pt-3 border-t border-default'">
				<li v-for="item in group.items" :key="item.label">
					<UTooltip :text="item.label" :content="{ side: 'right' }" :disabled="wide">
						<NuxtLink
							:to="item.to"
							:aria-current="route.path === item.to ? 'page' : isCurrent(item) ? 'true' : undefined"
							class="relative flex items-center justify-center nav-wide:justify-start gap-3 min-h-11 px-3 rounded-xl text-[0.9375rem] font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
							:class="isCurrent(item) ? 'bg-primary/10 text-primary before:absolute before:left-0 before:inset-y-2.5 before:w-1 before:rounded-r-full before:bg-primary' : 'text-default hover:bg-elevated hover:text-highlighted'"
						>
							<Icon :name="item.icon" class="text-xl shrink-0" aria-hidden="true" />
							<span class="sr-only nav-wide:not-sr-only">{{ item.label }}</span>
						</NuxtLink>
					</UTooltip>
				</li>
			</ul>
		</div>
	</nav>
</template>

<script lang="ts" setup>
import { useMediaQuery } from "@vueuse/core";
import { mainNavigation, settingsNavigation, type NavItem } from "~/utils/navigation";

// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();
const groups = computed(() => {
	const { track, categorize } = mainNavigation(todayDateString.value);
	return [
		{ label: "Activity", items: track },
		{ label: "Categorize", items: categorize },
		{ label: "", items: [settingsNavigation] },
	];
});

const route = useRoute();
const isCurrent = (item: NavItem) => item.match.test(route.path);

const choice = ref<"auto" | "wide" | "compact">("auto");
// Only decides whether hovering shows a tooltip, never a size.
const isLarge = useMediaQuery("(min-width: 64rem)");
const wide = computed(() => choice.value === "wide" || (choice.value === "auto" && isLarge.value));

/** The pressed button is replaced by its opposite, so focus moves to that one. */
async function choose(form: "wide" | "compact", event: MouseEvent) {
	const nav = (event.currentTarget as HTMLElement | null)?.closest("nav");
	choice.value = form;
	await nextTick();
	nav?.querySelector<HTMLElement>(`[aria-label="${form === "wide" ? "Collapse" : "Expand"} sidebar"]`)?.focus();
}
</script>
