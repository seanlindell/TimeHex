<template>
  <div :style="borderStyle" class="p-1 rounded-xl border-4 m-1 cursor-pointer">
    <div class="flex items-center gap-3">
      <div class="md:text-5xl text-2xl font-bold flex-shrink-0" :style="'color: ' + props.bucketBlock.Color">{{ props.bucketBlock.Code }}</div>
      <div class="lg:text-2xl md:text-xl text-sm font-bold flex-1 flex justify-center">{{ props.bucketBlock.Name }}</div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { Bucket } from "~~/shared/types/service/Bucket";

const props = defineProps<{
  bucketBlock: Bucket
}>();

const borderStyle = computed(() => ({
  borderColor: props.bucketBlock.Color,
}));

</script>
