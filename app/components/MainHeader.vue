<template>
	<!--
		The timer is the part that gives way when the header runs out of room: it
		may shrink, while the buttons beside it never do. Nothing in here may be
		wider than the screen, or every signed-in page scrolls sideways
		(e2e/header.spec.ts). The header stays pinned, so the timer shows three tag
		chips and counts the rest: a long list would wrap into rows that push its
		buttons off a short screen (a phone, or a desktop window zoomed to 400%).
		The dashboard widget shows all. Quick entry is an icon below the lg
		breakpoint for the same reason.
	-->
	<header class="app-header sticky top-0 z-10 w-full bg-default border-b border-default">
		<div class="mx-auto w-full max-w-7xl min-h-15 sm:min-h-18 px-3 sm:px-5 lg:px-8 py-2 flex items-center justify-between gap-2">
			<div class="flex min-w-0 flex-1">
				<CurrentFlow v-if="loggedIn" :max-tags="3" />
				<NuxtLink v-else to="/" class="flex text-2xl rounded-lg md:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"><TimeHexLogo /></NuxtLink>
			</div>

			<div v-if="loggedIn" class="flex items-center gap-1.5 shrink-0">
				<UButton icon="i-lucide-command" color="neutral" variant="outline" size="lg" aria-label="Quick entry" class="cursor-pointer" @click="openQuick"><span class="hidden lg:inline">Quick entry</span></UButton>
				<ColorModeButton class="hidden md:inline-flex" />
				<UPopover v-model:open="isOpen" :content="{ align: 'end' }">
					<button type="button" aria-label="Account menu" class="grid place-items-center w-10 h-10 rounded-full bg-primary/10 text-primary font-extrabold text-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
						<span aria-hidden="true">{{ initial }}</span>
					</button>

					<template #content>
						<div class="p-2 w-[min(16rem,calc(100vw-1rem))]">
							<div class="flex items-center justify-between gap-2 pl-2.5 min-h-10 mb-1">
								<p class="font-semibold text-highlighted wrap-anywhere">{{ user?.username }}</p>
								<!-- The header has no room for it on a phone. -->
								<ColorModeButton class="md:hidden shrink-0" />
							</div>
							<UButton block color="neutral" variant="ghost" size="lg" class="justify-start" to="/settings" icon="i-lucide-settings" @click="isOpen = false">Settings</UButton>
							<UButton block color="neutral" variant="ghost" size="lg" class="justify-start cursor-pointer" icon="i-lucide-log-out" @click.prevent="logout">Logout</UButton>
						</div>
					</template>
				</UPopover>
			</div>
			<UButton v-else to="/login">Login</UButton>
		</div>
	</header>
</template>

<script lang="ts" setup>
const { show: showQuick } = useQuickCommand();
// The button itself, since Safari does not focus a button on click: closing
// Quick entry returns focus here.
function openQuick(event: MouseEvent) {
	showQuick(event.target instanceof Element ? event.target.closest("button") : null);
}
const { loggedIn, user, clear } = useUserSession();
const initial = computed(() => [...(user.value?.username ?? "").trim()][0]?.toUpperCase() ?? "?");

const router = useRouter();

const isOpen = ref(false);

router.beforeEach(() => {
	isOpen.value = false;
});

const logout = async () => {
	await clear();
	await navigateTo("/login");
};
</script>

<style scoped>
/* On a very short screen the page needs the room more than the timer needs to stay in view. */
@media (height <= 25rem) {
	.app-header {
		position: static;
	}
}
</style>
