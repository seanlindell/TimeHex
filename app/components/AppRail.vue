<template>
	<nav aria-label="Main" class="fixed inset-y-0 left-0 z-20 w-18 flex-col items-center py-4 border-r border-default bg-elevated">
		<NuxtLink to="/dashboard" class="flex size-11 items-center justify-center rounded-full paint-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" aria-label="TimeHex home">
			<UIcon name="i-lucide-hexagon" class="size-6" aria-hidden="true" />
		</NuxtLink>

		<div class="mt-6 flex flex-col items-center gap-2">
			<UTooltip v-for="item in items" :key="item.to" :text="item.label" :content="{ side: 'right' }" :delay-duration="200">
				<NuxtLink
					:to="item.to"
					class="rail-link"
					:class="{ 'rail-link-active': item.active }"
					:aria-label="item.label"
					:aria-current="item.active ? 'page' : undefined"
				>
					<UIcon :name="item.icon" class="size-6" aria-hidden="true" />
				</NuxtLink>
			</UTooltip>

			<UPopover v-model:open="libraryOpen" :content="{ side: 'right', align: 'start', sideOffset: 10 }">
				<UTooltip text="Library" :content="{ side: 'right' }" :delay-duration="200">
					<button
						type="button"
						class="rail-link"
						:class="{ 'rail-link-active': libraryActive }"
						aria-label="Library"
						:aria-expanded="libraryOpen"
					>
						<UIcon name="i-lucide-library" class="size-6" aria-hidden="true" />
					</button>
				</UTooltip>

				<template #content>
					<LibraryMenu @navigate="libraryOpen = false" />
				</template>
			</UPopover>
		</div>

		<div class="mt-auto flex flex-col items-center gap-2">
			<!-- The running timer, wherever you are: its bucket's colour and code. -->
			<UTooltip v-if="flow != null && flow.Id != null" :text="`${flow.TimeBucketName} is running`" :content="{ side: 'right' }" :delay-duration="200">
				<NuxtLink
					to="/dashboard"
					class="relative flex size-11 items-center justify-center rounded-full text-[10px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
					:style="{ backgroundColor: flow.TimeBucketColor ?? undefined, color: textColorOn(flow.TimeBucketColor) }"
					:aria-label="`${flow.TimeBucketName} is running. Go to Home.`"
				>
					{{ flow.TimeBucketCode }}
					<span class="absolute -top-0.5 -right-0.5 flex size-3" aria-hidden="true">
						<span class="absolute inline-flex h-full w-full rounded-full bg-(--tiles-rose) opacity-60 animate-ping motion-reduce:animate-none" />
						<span class="relative inline-flex size-3 rounded-full border-2 border-(--tiles-surface) bg-(--tiles-rose)" />
					</span>
				</NuxtLink>
			</UTooltip>
			<ColorModeButton />
			<AccountMenu />
		</div>
	</nav>
</template>

<script setup lang="ts">
/**
 * The desktop shell: a slim rail of round icon buttons. The mobile shell is
 * AppTabBar; the two share the item list through useShellNavigation.
 */
const { items, libraryActive } = useShellNavigation();
const { flow } = useFlowData();

const libraryOpen = ref(false);
</script>

<style scoped>
@reference "~/assets/css/main.css";

.rail-link {
	@apply flex size-11 items-center justify-center rounded-full text-muted transition-colors motion-reduce:transition-none hover:bg-accented hover:text-default cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary;
}

.rail-link-active {
	@apply bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary;
}
</style>
