<template>
  <div :style="borderStyle" class="p-2 rounded-xl border-4 m-4">
    <div class="grid grid-cols-5 items-center">
      <div class="md:text-5xl text-2xl font-bold" :style="'color: ' + props.entryBlock.color">{{ props.entryBlock.code }}</div>
      <div class="flex flex-col gap-4">
        <div class="lg:text-2xl md:text-xl text-sm font-bold">{{ props.entryBlock.description }}</div>
        <div class="md:text-3xl text-base font-bold">{{ props.entryBlock.duration }}</div>
      </div>

      <div class="flex justify-between md:gap-5 items-center col-span-2 md:flex-row flex-col">
        <div class="md:text-3xl text-lg font-bold">{{ props.entryBlock.start }}</div>
        <div> <Icon name="i-heroicons:arrow-right" :size="iconSize" /></div>
        <div class="md:text-3xl text-lg font-bold">{{ props.entryBlock.end }}</div>
      </div>
      
      <div class="flex gap-4 justify-end items-center">
        <Icon class="cursor-pointer" name="i-heroicons:pencil-square" :size="iconSize" @click="editEntry(props.entryBlock.id)" />
        <Icon name="i-heroicons:trash" :size="iconSize" />
      </div>

    </div>
  </div>
</template>

<script lang="ts" setup>

const props = defineProps<
{ 
  entryBlock: {
    id: number,
    code: string,
    color: string,
    description: string,
    start: string,
    end: string,
    duration: string
  }
}>();

function editEntry(entryId: number | undefined) {
  if (!entryId) return;
	navigateTo(`/entry/${entryId}`);
}

const borderStyle = computed(() => ({
  borderColor: props.entryBlock.color,
}));

const iconSize = computed(() => (window !== undefined && window.innerWidth > 768 ? 50 : 25));
</script>