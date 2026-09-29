<template>
  <nav aria-label="Main" class="hidden z-11 md:block fixed w-50.3 h-full py-5 px-2 border-r">
    <div class="flex items-center justify-center flex-col">
      <div class="text-lg md:text-3xl font-extrabold">
        <span class="text-primary">Time</span>Hex
      </div>
      <div class="m-3 space-y-1 mb-3 pb-3 border-b last:border-b-0 dark:border-b-gray-600 border-b-gray-200">
        <ULink 
          raw
          active-class="bg-primary text-inverted"
          to="/dashboard" 
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="heroicons:presentation-chart-bar-solid" class="size-10" aria-hidden="true"/>
          <span>Dashboard</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          to="/buckets"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="heroicons:archive-box-solid" class="size-10" aria-hidden="true"/>
          <span>Buckets</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          to="/goals"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="heroicons:chart-bar-solid" class="size-10" aria-hidden="true"/>
          <span>Goals</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          to="/tags"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="heroicons:tag-solid" class="size-10" aria-hidden="true"/>
          <span>Tags</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          to="/entryquery"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="heroicons:magnifying-glass-solid" class="size-10" aria-hidden="true"/>
          <span>Entry Query</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          :to="daySummaryLink"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="heroicons:sun-solid" class="size-10" aria-hidden="true"/>
          <span>Day Summary</span>
        </ULink>
        <ULink 
          raw
          active-class="bg-primary text-inverted"
          to="/monthreport" 
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="heroicons:calendar-days-solid" class="size-10" aria-hidden="true"/>
          <span>Month Report</span>
        </ULink>
      </div>
    </div>
  </nav>
</template>

<script lang="ts" setup>
// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();
const daySummaryLink = computed(() => `/day/${todayDateString.value}`);

</script>

<style>

</style>