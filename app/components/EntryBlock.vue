<template>
  <div :style="borderStyle" class="p-2 rounded-xl border-4 m-4 hover:bg-elevated cursor-pointer transition-colors duration-200" @click="editEntry(props.entryBlock.id)">
    <div class="grid grid-cols-7 md:grid-cols-8 items-center">
      <div class="md:text-5xl text-2xl font-bold" :style="'color: ' + props.entryBlock.color">{{ props.entryBlock.code }}</div>
      <div class="flex flex-col md:gap-2 col-span-2">
        <div class="lg:text-2xl md:text-xl text-lg font-bold">{{ props.entryBlock.description }}</div>
        <div class="md:text-3xl text-lg font-bold">{{ props.entryBlock.duration }}</div>
      </div>

      <div class="flex justify-between md:gap-5 items-center col-span-4 flex-row mr-2">
        <div class="md:text-3xl text-xl font-bold">{{ props.entryBlock.start }}</div>
        <div> <Icon name="i-heroicons:arrow-right" :size="iconSize" /></div>
        <div class="md:text-3xl text-xl font-bold">{{ props.entryBlock.end }}</div>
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