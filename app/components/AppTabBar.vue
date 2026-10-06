<template>
	<nav aria-label="Main" class="fixed inset-x-0 bottom-0 z-20 border-t border-default bg-elevated pb-[env(safe-area-inset-bottom)]">
		<div class="grid grid-cols-6 items-end h-16">
			<NuxtLink
				v-for="item in items.slice(0, 2)"
				:key="item.to"
				:to="item.to"
				class="tab-link"
				:class="{ 'tab-link-active': item.active }"
				:aria-current="item.active ? 'page' : undefined"
			>
				<UIcon :name="item.icon" class="size-6" aria-hidden="true" />
				<span class="tab-label">{{ item.label }}</span>
			</NuxtLink>

			<div class="flex justify-center -translate-y-4">
				<button
					type="button"
					class="flex size-14 items-center justify-center rounded-full paint-brand border-4 border-(--tiles-surface) cursor-pointer tile-press active:tile-press-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
					:aria-label="isRunning ? 'Switch timer' : 'Start timer'"
					@click="show"
				>
					<UIcon :name="isRunning ? 'i-lucide-arrow-left-right' : 'i-lucide-play'" class="size-7" aria-hidden="true" />
				</button>
			</div>

			<NuxtLink
				v-for="item in items.slice(2)"
				:key="item.to"
				:to="item.to"
				class="tab-link"
				:class="{ 'tab-link-active': item.active }"
				:aria-current="item.active ? 'page' : undefined"
			>
				<UIcon :name="item.icon" class="size-6" aria-hidden="true" />
				<span class="tab-label">{{ item.label }}</span>
			</NuxtLink>

			<UPopover v-model:open="libraryOpen" :content="{ side: 'top', align: 'end', sideOffset: 8 }">
				<button
					type="button"
					class="tab-link w-full"
					:class="{ 'tab-link-active': libraryActive || route.path === '/settings' }"
					:aria-expanded="libraryOpen"
				>
					<UIcon name="i-lucide-library" class="size-6" aria-hidden="true" />
					<span class="tab-label">Library</span>
				</button>

				<template #content>
					<LibraryMenu account @navigate="libraryOpen = false" />
				</template>
			</UPopover>
		</div>
	</nav>
</template>

<script setup lang="ts">
/**
 * The mobile shell: five tabs with the Timer button raised in the centre,
 * everything within a thumb's reach. The desktop shell is AppRail. A phone
 * has no rail foot, so the Library popover also carries Settings, the colour
 * mode and Log out.
 */
const { items, libraryActive } = useShellNavigation();
const { show } = useTimerSheet();
const { isRunning } = useFlowData();

const route = useRoute();

const libraryOpen = ref(false);
</script>

<style scoped>
@reference "~/assets/css/main.css";

.tab-link {
	@apply flex h-16 flex-col items-center justify-center gap-1 text-muted cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary;
}

.tab-link-active {
	@apply text-primary;
}

.tab-label {
	@apply text-[11px] font-medium leading-none;
}
</style>
