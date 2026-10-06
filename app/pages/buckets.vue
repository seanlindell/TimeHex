<template>
  <div class="flex flex-col gap-4">
    <div class="flex items-center justify-between gap-2">
      <h1 class="text-xl font-semibold">Buckets</h1>
      <UButton to="/bucket" icon="i-lucide-plus" size="sm" aria-label="Create bucket">New</UButton>
    </div>
    <BucketsList />
    <DeletedBucketsList />
  </div>
</template>
