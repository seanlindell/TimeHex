<template>
  <div class="flex flex-col gap-4">
    <div class="flex items-center justify-between gap-2">
      <h1 class="text-xl font-semibold">Tags</h1>
      <UButton to="/tag" icon="i-lucide-plus" size="sm" aria-label="Create tag">New</UButton>
    </div>
    <TagList />
  </div>
</template>
