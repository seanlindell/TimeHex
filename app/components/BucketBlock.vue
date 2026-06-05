<template>
  <div :style="borderStyle" class="md:p-2 rounded-xl border-4 md:m-3 cursor-pointer hover:bg-elevated" @click="editBucket(props.bucketBlock.Id)">
    <div class="flex items-center justify-between md:gap-3">
      <div class="flex flex-col gap-4 p-3 md:min-w-40 min-w-27">
        <div class="md:text-5xl text-4xl font-bold text-center" :style="'color: ' + props.bucketBlock.Color">{{ props.bucketBlock.Code }}</div>
        <div class="lg:text-2xl md:text-xl text-sm font-bold text-center">{{ props.bucketBlock.Name }}</div>
      </div>

    </div>
  </div>
</template>

<script lang="ts" setup>
import type { Bucket } from "~~/shared/types/service/Bucket";

const props = defineProps<{
  bucketBlock: Bucket
}>();

function editBucket(bucketId: number | undefined) {
  if (!bucketId) return;
	navigateTo(`/bucket/${bucketId}`);
}

const borderStyle = computed(() => ({
  borderColor: props.bucketBlock.Color,
}));

</script>
