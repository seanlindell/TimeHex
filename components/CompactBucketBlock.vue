<template>
  <div :style="borderStyle" class="p-1 rounded-xl border-4 m-1 cursor-pointer hover:bg-gray-800">
    <div class="flex items-center gap-3">
      <div class="md:text-5xl text-2xl font-bold flex-shrink-0" :style="'color: ' + props.bucketBlock.color">{{ props.bucketBlock.code }}</div>
      <div class="lg:text-2xl md:text-xl text-sm font-bold flex-1 flex justify-center">{{ props.bucketBlock.name }}</div>
    </div>
  </div>
</template>

<script setup>
const props = defineProps({
  bucketBlock: {
    default: {
      id: 0,
      name: "",
      code: "",
      color: "#000000",
    },
  }
});

const borderStyle = computed(() => ({
  borderColor: props.bucketBlock.color,
}));

</script>