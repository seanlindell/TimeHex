<template>
  <nav aria-label="Main" class="hidden z-11 md:block fixed w-50 h-full py-5 px-2 border-r">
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
          <UIcon name="i-lucide-layout-dashboard" aria-hidden="true"/>
          <span>Dashboard</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          to="/buckets"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="i-lucide-archive" aria-hidden="true"/>
          <span>Buckets</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          to="/goals"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="i-lucide-target" aria-hidden="true"/>
          <span>Goals</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          to="/tags"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="i-lucide-tag" aria-hidden="true"/>
          <span>Tags</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          to="/entryquery"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="i-lucide-search" aria-hidden="true"/>
          <span>Entry Query</span>
        </ULink>
        <ULink
          raw
          active-class="bg-primary text-inverted"
          :to="daySummaryLink"
          prefetch-on="interaction"
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="i-lucide-sun" aria-hidden="true"/>
          <span>Day Summary</span>
        </ULink>
        <ULink 
          raw
          active-class="bg-primary text-inverted"
          to="/monthreport" 
          class="flex items-center gap-x-2 cursor-pointer px-4 py-1.5 hover:bg-primary rounded-md hover:text-inverted transition-all motion-reduce:transition-none"
        >
          <UIcon name="i-lucide-calendar-days" aria-hidden="true"/>
          <span>Month Report</span>
        </ULink>
      </div>
    </div>
  </nav>
</template>

<script lang="ts" setup>
// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();
// The day page draws a chart, so its link loads the page on hover, focus or
// touch, not on sight like the others: every page has this link, and the chart
// engine is the largest file in the app.
const daySummaryLink = computed(() => `/day/${todayDateString.value}`);

</script>

<style>

</style>