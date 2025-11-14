<template>
  <div class="sticky top-0 z-10 py-2 px-2 w-full flex items-center justify-between border-b" style="background-color: var(--color-slate-900);">
    <div>
      <CurrentFlow />
    </div>
    
    <div v-if="loggedIn" class="flex items-center gap-2">
      <UPopover>
        <UButton color="neutral" variant="subtle" > 
          <Icon name="i-heroicons:user-circle" size="35" />
        </UButton>

        <template #content>
          <div class="flex flex-col gap-2 p-5">
            <div class="text-lg text-center">{{ user?.username }}</div>
            <UButton block class="cursor-pointer" to="/settings">Settings</UButton>
            <UButton block class="cursor-pointer" @click.prevent="logout" >Logout</UButton>
            <div class="md:hidden flex flex-col gap-2">
              <hr>
              <UButton block class="cursor-pointer" to="/dashboard">Dashboard</UButton>
              <UButton block class="cursor-pointer" :to="daySummaryLink">Day Summary</UButton>
              <UButton block class="cursor-pointer" to="/buckets">Buckets</UButton>
              <UButton block class="cursor-pointer" to="/goals">Goals</UButton>
            </div>
          </div>
        </template>
      </UPopover>
      
    </div>
    <div v-else>
      <UButton class="cursor-pointer" to="/login">Login</UButton>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { DateTime } from 'luxon';

const { loggedIn, user, session, fetch, clear } = useUserSession();

const date = DateTime.now();
const currentDate = ref(date.toFormat("yyyy-MM-dd"));
const daySummaryLink = ref(`/day/${currentDate.value}`);

const logout = async () => {
	await clear();
	navigateTo("/login");
};

</script>

<style>

</style>