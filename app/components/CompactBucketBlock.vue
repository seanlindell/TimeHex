<template>
  <div class="flex items-center gap-3 px-2.5 py-2 rounded-sm cursor-pointer">
    <span class="size-2 rounded-full shrink-0" :style="{ backgroundColor: props.bucketBlock.Color }" aria-hidden="true" />
    <span class="readout text-sm font-semibold w-12 shrink-0" :style="{ color: props.bucketBlock.Color }">{{ props.bucketBlock.Code }}</span>
    <span class="text-sm text-default truncate">{{ props.bucketBlock.Name }}</span>
  </div>
</template>

<script lang="ts" setup>
import type { Bucket } from "~~/shared/types/service/Bucket";

const props = defineProps<{
  bucketBlock: Bucket
}>();
</script>
