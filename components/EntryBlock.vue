<template>
  <div :style="borderStyle" class="p-2 rounded-xl border-4 m-4">
    <div class="grid grid-cols-5 items-center">
      <div class="text-5xl font-bold" :style="'color: ' + props.entryBlock.color">{{ props.entryBlock.code }}</div>
      <div class="flex flex-col gap-2">
        <div class="lg:text-2xl md:text-xl font-bold text-base">{{ props.entryBlock.description }}</div>
        <div class="text-3xl font-bold">{{ props.entryBlock.duration }}</div>
      </div>
      <div class="flex justify-between gap-5 items-center col-span-2">
        <div class="text-3xl font-bold">{{ props.entryBlock.start }}</div>
        <div class="text-2xl"> <Icon name="i-heroicons:arrow-right" size="50" /></div>
        <div class="text-3xl font-bold">{{ props.entryBlock.end }}</div>
      </div>
      <div class="flex gap-4 justify-end items-center">
        <Icon class="cursor-pointer" name="i-heroicons:pencil-square" size="50" @click="editEntry(props.entryBlock.id)" />
        <Icon name="i-heroicons:trash" size="50" />
      </div>

    </div>
  </div>
</template>

<script setup>
const props = defineProps({
  entryBlock: {
    default: {
      id: 0,
      code: "",
      color: "#000000",
      description: "",
      start: "",
      end: "",
      duration: "",
    },
  }
});

function editEntry(entryId) {
	navigateTo(`/entry/${entryId}`);
}

const borderStyle = computed(() => ({
  borderColor: props.entryBlock.color,
}));
</script>