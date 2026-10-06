<template>
  <div class="flex flex-col gap-4">
    <div class="flex items-center justify-between gap-2">
      <h1 class="text-xl font-semibold">Goals</h1>
      <UButton to="/goal" icon="i-lucide-plus" size="sm" aria-label="Create goal">New</UButton>
    </div>
    <GoalsList />
  </div>
</template>
