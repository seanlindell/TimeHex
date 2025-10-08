<template>
  <div>
    <div class="text-2xl font-h2ld text-center font-bold py-2">
      Month Report
    </div>

    <CalendarGrid :user-data="calendarData" />
  </div>
</template>

<script lang="ts" setup>
const calendarData = {
  '2025-08-01': [
    { id: 1, title: 'Workout completed' },
    { id: 2, title: '8 glasses of water' }
  ],
  '2025-08-03': [
    { id: 3, title: 'Meeting at 2pm' },
    { id: 4, title: 'Gym session' },
    { id: 6, title: 'Gym session' },
    { id: 7, title: 'Gym session' },
    { id: 8, title: 'Gym session' },
    { id: 9, title: 'Gym session' },
    { id: 10, title: 'Gym session' }
  ],
  '2025-08-15': [
    { id: 5, title: 'Doctor appointment' }
  ]
}
</script>

<style>

</style>