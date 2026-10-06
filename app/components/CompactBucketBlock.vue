<template>
  <div class="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2">
    <span class="size-3 shrink-0 rounded-[3px]" :style="{ backgroundColor: props.bucketBlock.Color }" aria-hidden="true" />
    <span class="display w-12 shrink-0 text-base font-semibold" :style="{ color: props.bucketBlock.Color }">{{ props.bucketBlock.Code }}</span>
    <span class="min-w-0 flex-1 truncate text-sm font-medium text-highlighted">{{ props.bucketBlock.Name }}</span>
  </div>
</template>

<script lang="ts" setup>
import type { Bucket } from "~~/shared/types/service/Bucket";

const props = defineProps<{
  bucketBlock: Bucket
}>();
</script>
