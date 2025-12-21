<template>
  <div :style="borderStyle" class="md:p-2 rounded-xl border-4 md:m-3 cursor-pointer hover:bg-gray-800" @click="editBucket(props.bucketBlock.id)">
    <div class="flex items-center justify-between md:gap-3">
      <div class="flex flex-col gap-4 p-3 md:min-w-40 min-w-27">
        <div class="md:text-5xl text-4xl font-bold text-center" :style="'color: ' + props.bucketBlock.color">{{ props.bucketBlock.code }}</div>
        <div class="lg:text-2xl md:text-xl text-sm font-bold text-center">{{ props.bucketBlock.name }}</div>
      </div>
      
    </div>
  </div>
</template>

<script lang="ts" setup>
const props = defineProps<{
  bucketBlock: timeBucketType
}>();

function editBucket(bucketId: number | undefined) {
  if (!bucketId) return;
	navigateTo(`/bucket/${bucketId}`);
}

const borderStyle = computed(() => ({
  borderColor: props.bucketBlock.color,
}));

</script>