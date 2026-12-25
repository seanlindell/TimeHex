<template>
  <!--
    The timer is the part that gives way when the header runs out of room: it
    may shrink, while the buttons beside it, the account button being the only
    navigation on a phone, never do. Nothing in here may be wider than the
    screen, or every signed-in page scrolls sideways (e2e/header.spec.ts). The
    header stays pinned, so the timer shows three tag chips and counts the
    rest: a long list would wrap into rows that push its buttons off a short
    screen (a phone, or a desktop window zoomed to 400%). The dashboard widget
    shows all. Quick entry is an icon below the md breakpoint for the same
    reason.
  -->
  <header class="sticky top-0 z-10 py-2 px-2 w-full flex items-center justify-between gap-2 border-b" style="background-color: var(--ui-bg);">
    <div class="flex min-w-0 flex-1">
      <CurrentFlow :max-tags="3" />
    </div>

    <div v-if="loggedIn" class="flex items-center gap-2 shrink-0">
      <UButton icon="i-lucide-command" color="neutral" variant="outline" aria-label="Quick entry" @click="openQuick"><span class="hidden md:inline">Quick entry</span></UButton>
      <ColorModeButton class="md:block hidden" />
      <UPopover v-model:open="isOpen">
        <UButton color="neutral" variant="subtle" aria-label="Account menu">
          <Icon name="i-lucide-circle-user-round" size="35" aria-hidden="true" />
        </UButton>

        <template #content>
          <div class="flex flex-col gap-2 p-5 w-[min(20rem,calc(100vw-1rem))]">
            <div class="text-lg text-center">{{ user?.username }}</div>
            <nav aria-label="Main" class="md:hidden flex flex-col gap-3">
              <UButton block size="xl" class="cursor-pointer" to="/dashboard" icon="i-lucide-layout-dashboard">Dashboard</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/buckets" icon="i-lucide-archive">Buckets</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/goals" icon="i-lucide-target">Goals</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/tags" icon="i-lucide-tag">Tags</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/entryquery" icon="i-lucide-search">Entry Query</UButton>
              <UButton block size="xl" class="cursor-pointer" :to="daySummaryLink" prefetch-on="interaction" icon="i-lucide-sun">Day Summary</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/monthreport" icon="i-lucide-calendar-days">Month Report</UButton>
              <hr>
            </nav>
            <UButton block size="xl" class="cursor-pointer" to="/settings" icon="i-lucide-settings">Settings</UButton>
            <UButton block size="xl" class="cursor-pointer" icon="i-lucide-power" @click.prevent="logout">Logout</UButton>
          </div>
        </template>
      </UPopover>
      
    </div>
    <div v-else>
      <UButton class="cursor-pointer" to="/login">Login</UButton>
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

// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();
// Loaded on touch, not on sight: see MainSidebar.vue.
const daySummaryLink = computed(() => `/day/${todayDateString.value}`);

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

<style>

</style>