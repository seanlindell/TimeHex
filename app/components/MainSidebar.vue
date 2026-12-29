<template>
	<!-- Icons only at md, where a tablet or a split window needs the room; labels from lg. -->
	<nav aria-label="Main" class="hidden md:flex fixed inset-y-0 left-0 z-11 w-18 lg:w-58 flex-col gap-1 px-3 py-4 bg-(--th-shell) border-r border-default overflow-y-auto">
		<NuxtLink
			to="/dashboard"
			aria-label="TimeHex dashboard"
			class="flex items-center gap-2.5 self-center lg:self-stretch px-2 pb-1 mb-4 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		>
			<BrandMark class="w-8 h-8 shrink-0 text-primary" />
			<span class="hidden lg:inline display text-2xl text-highlighted"><span class="text-primary">Time</span>Hex</span>
		</NuxtLink>

		<template v-for="(group, name) in groups" :key="name">
			<ul class="flex flex-col gap-1 not-first-of-type:mt-3 not-first-of-type:pt-3 not-first-of-type:border-t border-default">
				<li v-for="item in group" :key="item.label">
					<UTooltip :text="item.label" :content="{ side: 'right' }" :disabled="isLarge">
						<NuxtLink
							:to="item.to"
							:aria-current="isCurrent(item) ? 'page' : undefined"
							class="group flex items-center justify-center lg:justify-start gap-3 h-11 lg:h-10 px-3 rounded-xl font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
							:class="isCurrent(item) ? 'bg-primary text-inverted' : 'text-default hover:bg-elevated hover:text-highlighted'"
						>
							<Icon :name="item.icon" class="text-[1.35rem] lg:text-[1.15rem] shrink-0" aria-hidden="true" />
							<span class="sr-only lg:not-sr-only">{{ item.label }}</span>
						</NuxtLink>
					</UTooltip>
				</li>
			</ul>
		</template>

		<div class="mt-auto pt-3">
			<NuxtLink
				to="/settings"
				:aria-current="route.path === '/settings' ? 'page' : undefined"
				class="flex items-center justify-center lg:justify-start gap-3 h-11 lg:h-10 px-3 rounded-xl font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				:class="route.path === '/settings' ? 'bg-primary text-inverted' : 'text-default hover:bg-elevated hover:text-highlighted'"
			>
				<Icon name="i-lucide-settings" class="text-[1.35rem] lg:text-[1.15rem] shrink-0" aria-hidden="true" />
				<span class="sr-only lg:not-sr-only">Settings</span>
			</NuxtLink>
		</div>
	</nav>
</template>

<script lang="ts" setup>
import { useMediaQuery } from "@vueuse/core";
import { mainNavigation, type NavItem } from "~/utils/navigation";

// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();
const groups = computed(() => mainNavigation(todayDateString.value));

const route = useRoute();
const isCurrent = (item: NavItem) => item.match.test(route.path);

// Only decides whether hovering shows a tooltip, never a size.
const isLarge = useMediaQuery("(min-width: 64rem)");
</script>
