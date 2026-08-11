<template>
  <div class="hidden z-11 md:block fixed w-50.3 h-full py-5 px-2 border-r">
    <div class="flex items-center justify-center flex-col">
      <div class="text-lg md:text-3xl font-extrabold">
        <span class="text-emerald-500">Time</span>Hex
      </div>
      <div class="m-3 space-y-1 mb-3 pb-3 border-b last:border-b-0 dark:border-b-gray-600 border-b-gray-200">
        <ULink 
          raw
          active-class="bg-emerald-500 text-white"
          to="/dashboard" 
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-emerald-500 rounded-md hover:text-white transition-all"
        >
          <UIcon name="heroicons:presentation-chart-bar-solid" class="size-10"/>
          <span>Dashboard</span>
        </ULink>
        <ULink
          raw
          active-class="bg-emerald-500 text-white"
          to="/buckets"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-emerald-500 rounded-md hover:text-white transition-all"
        >
          <UIcon name="heroicons:archive-box-solid" class="size-10"/>
          <span>Buckets</span>
        </ULink>
        <ULink
          raw
          active-class="bg-emerald-500 text-white"
          to="/goals"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-emerald-500 rounded-md hover:text-white transition-all"
        >
          <UIcon name="heroicons:chart-bar-solid" class="size-10"/>
          <span>Goals</span>
        </ULink>
        <ULink
          raw
          active-class="bg-emerald-500 text-white"
          to="/tags"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-emerald-500 rounded-md hover:text-white transition-all"
        >
          <UIcon name="heroicons:tag-solid" class="size-10"/>
          <span>Tags</span>
        </ULink>
        <ULink
          raw
          active-class="bg-emerald-500 text-white"
          to="/entryquery"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-emerald-500 rounded-md hover:text-white transition-all"
        >
          <UIcon name="heroicons:magnifying-glass-solid" class="size-10"/>
          <span>Entry Query</span>
        </ULink>
        <ULink
          raw
          active-class="bg-emerald-500 text-white"
          :to="daySummaryLink"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-emerald-500 rounded-md hover:text-white transition-all"
        >
          <UIcon name="heroicons:sun-solid" class="size-10"/>
          <span>Day Summary</span>
        </ULink>
        <ULink 
          raw
          active-class="bg-emerald-500 text-white"
          to="/monthreport" 
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-emerald-500 rounded-md hover:text-white transition-all"
        >
          <UIcon name="heroicons:calendar-days-solid" class="size-10"/>
          <span>Month Report</span>
        </ULink>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();
const daySummaryLink = computed(() => `/day/${todayDateString.value}`);

</script>

<style>

</style>