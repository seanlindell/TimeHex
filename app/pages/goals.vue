<template>
  <div>
    <h1 class="sr-only">Goals</h1>
    <NuxtLink to="/goal" aria-label="Create goal" class="p-2 rounded-xl border-4 m-4 cursor-pointer border-gray-400 hover:bg-elevated flex items-center justify-around focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
      <Icon name="i-lucide-circle-plus" :size="38" aria-hidden="true" />
    </NuxtLink>
    <GoalsList />
  </div>
</template>

<script setup lang="ts">
useHead({ title: "Goals" });
</script>
