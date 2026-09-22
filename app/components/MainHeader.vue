<template>
  <header class="sticky top-0 z-10 py-2 px-2 w-full flex items-center justify-between border-b" style="background-color: var(--ui-bg);">
    <div>
      <CurrentFlow />
    </div>
    
    <div v-if="loggedIn" class="flex items-center gap-2">
      <ColorModeButton class="md:block hidden" />
      <UPopover v-model:open="isOpen">
        <UButton color="neutral" variant="subtle" aria-label="Account menu">
          <Icon name="i-heroicons:user-circle" size="35" aria-hidden="true" />
        </UButton>

        <template #content>
          <div class="flex flex-col gap-2 p-5 min-w-80">
            <div class="text-lg text-center">{{ user?.username }}</div>
            <nav aria-label="Main" class="md:hidden flex flex-col gap-3">
              <UButton block size="xl" class="cursor-pointer" to="/dashboard" icon="heroicons:presentation-chart-bar-solid">Dashboard</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/buckets" icon="heroicons:archive-box-solid">Buckets</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/goals" icon="heroicons:chart-bar-solid">Goals</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/tags" icon="heroicons:tag-solid">Tags</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/entryquery" icon="heroicons:magnifying-glass-solid">Entry Query</UButton>
              <UButton block size="xl" class="cursor-pointer" :to="daySummaryLink" icon="heroicons:sun-solid">Day Summary</UButton>
              <UButton block size="xl" class="cursor-pointer" to="/monthreport" icon="heroicons:calendar-days-solid">Month Report</UButton>
              <hr>
            </nav>
            <UButton block size="xl" class="cursor-pointer" to="/settings" icon="heroicons:cog-6-tooth-solid">Settings</UButton>
            <UButton block size="xl" class="cursor-pointer" icon="heroicons:power-solid" @click.prevent="logout">Logout</UButton>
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
const { loggedIn, user, clear } = useUserSession();

// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();
const daySummaryLink = computed(() => `/day/${todayDateString.value}`);

const router = useRouter();

const isOpen = ref(false);

router.beforeEach(() => {
  isOpen.value = false;
});

const logout = async () => {
	await clear();
	navigateTo("/login");
};

if (!loggedIn.value) {
	navigateTo("/login");
}

</script>

<style>

</style>